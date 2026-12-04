import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { createApp } from './app.js'
import { createJobs } from './jobs.js'

function stream() {
  const handlers = {}
  return {
    setEncoding() {},
    on(event, fn) {
      ;(handlers[event] ||= []).push(fn)
      return this
    },
    emit(event, data) {
      for (const fn of handlers[event] || []) fn(data)
    },
  }
}

function fakeSpawn(dir) {
  return () => {
    const child = stream()
    child.stdout = stream()
    child.stderr = stream()
    child.kill = () => child.emit('close', null)
    queueMicrotask(async () => {
      await fs.writeFile(path.join(dir.current, 'Clip.mp4'), Buffer.from('fake-video'))
      child.stdout.emit('data', 'MARLOW|50%|1MiB/s|00:02\n')
      child.emit('close', 0)
    })
    return child
  }
}

async function listen(app) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}

describe('queue limits', () => {
  it('refuses a second job while one is running, and cancel removes the temp folder', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'marlow-limit-'))
    const tools = { ytdlp: 'yt-dlp', ffmpeg: 'ffmpeg', status: 'ready' }
    let child
    const jobs = createJobs({
      tools,
      root,
      maxActive: 1,
      stallMs: 50,
      resolveUrl: async (input) => {
        const { assertPublicHttpUrl } = await import('./validate.js')
        return assertPublicHttpUrl(input, async () => [{ address: '93.184.216.34', family: 4 }])
      },
      spawnProcess: () => {
        child = stream()
        child.stdout = stream()
        child.stderr = stream()
        child.pid = 0
        child.kill = () => child.emit('close', null)
        return child
      },
    })
    try {
      const first = await jobs.start({ url: 'https://example.com/a', quality: 'max', filename: '', ip: '9.9.9.9' })
      assert.equal(first.status, 202)
      const second = await jobs.start({ url: 'https://example.com/b', quality: 'max', filename: '', ip: '9.9.9.9' })
      assert.equal(second.status, 429)
      const dir = path.join(root, first.body.id)
      assert.equal(jobs.cancel(first.body.id), true)
      await new Promise((resolve) => setTimeout(resolve, 20))
      assert.equal(jobs.get(first.body.id).status, 'cancelled')
      await fs.access(dir).then(() => assert.fail('temp dir remained'), () => {})
    } finally {
      jobs.stopAll()
      await fs.rm(root, { recursive: true, force: true })
    }
  })
})

describe('HTTP API', () => {
  it('serves health, blocks private URLs, and streams a finished file', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'marlow-test-'))
    const slot = { current: '' }
    const tools = { ytdlp: 'yt-dlp', ffmpeg: 'ffmpeg', ffmpegLocation: '/usr/bin', status: 'ready' }
    const jobs = createJobs({
      tools,
      root,
      resolveUrl: async (input) => {
        const { assertPublicHttpUrl } = await import('./validate.js')
        return assertPublicHttpUrl(input, async () => [{ address: '93.184.216.34', family: 4 }])
      },
      spawnProcess: (bin, args) => {
        const output = args[args.indexOf('-o') + 1]
        slot.current = path.dirname(output)
        return fakeSpawn(slot)()
      },
    })
    const server = await listen(createApp({ jobs, tools }))
    const base = `http://127.0.0.1:${server.address().port}`
    try {
      const health = await fetch(`${base}/api/health`)
      assert.equal(health.status, 200)
      assert.deepEqual(await health.json(), { ok: true, ytdlp: true, ffmpeg: true, status: 'ready' })

      const page = await fetch(`${base}/`)
      assert.equal(page.status, 200)
      assert.match(await page.text(), /id="go"/)

      const blocked = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'http://127.0.0.1/secret' }),
      })
      assert.equal(blocked.status, 400)
      assert.match((await blocked.json()).message, /private network/)

      const probe = await fetch(`${base}/api/probe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'http://169.254.169.254/latest' }),
      })
      assert.equal(probe.status, 400)

      const badQuality = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/v', quality: '4k' }),
      })
      assert.equal(badQuality.status, 400)

      const created = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/watch?v=1', quality: 'max', filename: '../My clip.mp4' }),
      })
      assert.equal(created.status, 202)
      const { id } = await created.json()
      assert.match(id, /^[0-9a-f-]{36}$/)

      let body = {}
      for (let attempt = 0; attempt < 20; attempt += 1) {
        body = await (await fetch(`${base}/api/jobs/${id}`)).json()
        if (body.status === 'done' || body.status === 'failed') break
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      assert.equal(body.status, 'done')
      assert.equal(body.percent, 100)

      const events = await fetch(`${base}/api/jobs/${id}/events`)
      assert.equal(events.headers.get('content-type'), 'text/event-stream')
      const reader = events.body.getReader()
      const { value } = await reader.read()
      await reader.cancel()
      assert.match(Buffer.from(value).toString(), /event: done/)

      const partial = await fetch(`${base}/api/jobs/${id}/file`, { headers: { range: 'bytes=0-3' } })
      assert.equal(partial.status, 206)
      assert.equal(partial.headers.get('content-range'), 'bytes 0-3/10')
      assert.equal(Buffer.from(await partial.arrayBuffer()).toString(), 'fake')

      const file = await fetch(`${base}/api/jobs/${id}/file`)
      assert.equal(file.status, 200)
      assert.match(file.headers.get('content-disposition'), /attachment; filename="My clip\.mp4"/)
      assert.equal(Buffer.from(await file.arrayBuffer()).toString(), 'fake-video')

      const missing = await fetch(`${base}/api/jobs/not-an-id`)
      assert.equal(missing.status, 404)
    } finally {
      jobs.stopAll()
      await new Promise((resolve) => server.close(resolve))
      await fs.rm(root, { recursive: true, force: true })
    }
  })

  it('reports when the downloader is not ready', async () => {
    const tools = { ytdlp: '', ffmpeg: '', status: 'fetching yt-dlp' }
    const jobs = createJobs({ tools, root: os.tmpdir() })
    const server = await listen(createApp({ jobs, tools }))
    try {
      const health = await fetch(`http://127.0.0.1:${server.address().port}/api/health`)
      assert.equal(health.status, 503)
      const body = await health.json()
      assert.equal(body.ok, false)
      assert.equal(body.status, 'fetching yt-dlp')
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })
})

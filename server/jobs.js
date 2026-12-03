import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { buildArgs } from './args.js'
import { allowHit } from './limit.js'
import { humanizeError, parseProgress } from './progress.js'
import { assertPublicHttpUrl, contentDisposition, extensionFor, normalizeQuality, sanitizeFilename } from './validate.js'

const MEDIA = new Set(['.mp4', '.mkv', '.webm', '.mp3', '.m4a'])
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function defaultSpawn(bin, args, opts) {
  return spawn(bin, args, opts)
}

export function createJobs({
  tools,
  root,
  spawnProcess = defaultSpawn,
  resolveUrl = assertPublicHttpUrl,
  maxActive = 2,
  now = () => Date.now(),
} = {}) {
  const jobs = new Map()
  const hits = new Map()

  function activeCount() {
    let count = 0
    for (const job of jobs.values()) {
      if (job.status === 'downloading' || job.status === 'merging') count += 1
    }
    return count
  }

  function broadcast(job, event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
    for (const res of job.listeners) res.write(payload)
  }

  function snapshot(job) {
    return {
      id: job.id,
      status: job.status,
      percent: job.percent,
      speed: job.speed,
      message: job.message,
      filename: job.filename,
    }
  }

  function push(job) {
    const data = snapshot(job)
    if (job.status === 'done') broadcast(job, 'done', data)
    else if (job.status === 'failed' || job.status === 'cancelled') broadcast(job, 'failed', data)
    else broadcast(job, 'progress', data)
  }

  async function outputFile(job) {
    const names = await fs.readdir(job.dir).catch(() => [])
    const found = names
      .filter((name) => MEDIA.has(path.extname(name).toLowerCase()) && !name.endsWith('.part'))
      .sort()
    if (!found.length) return null
    const file = path.resolve(job.dir, found[0])
    if (!file.startsWith(path.resolve(job.dir) + path.sep)) return null
    return file
  }

  function finish(job, code) {
    if (job.settled) return
    job.settled = true
    if (job.cancelled) {
      job.status = 'cancelled'
      job.message = 'Cancelled.'
      push(job)
      return
    }
    if (code === 0) {
      outputFile(job).then((file) => {
        if (!file) {
          job.status = 'failed'
          job.message = 'The file did not finish.'
        } else {
          job.file = file
          job.filename = job.filename || path.basename(file)
          job.status = 'done'
          job.percent = 100
          job.speed = ''
          job.message = 'Saved.'
        }
        push(job)
      })
      return
    }
    job.status = 'failed'
    job.message = humanizeError(job.stderr || `ERROR: yt-dlp exited ${code ?? 1}`)
    push(job)
  }

  function consume(job, line) {
    const parsed = parseProgress(line)
    if (!parsed) return
    if (parsed.type === 'progress' && job.status !== 'merging') {
      job.status = 'downloading'
      job.percent = parsed.percent
      job.speed = parsed.speed
      job.message = ''
      push(job)
    } else if (parsed.type === 'status') {
      job.status = 'merging'
      job.message = parsed.status
      job.speed = ''
      push(job)
    } else if (parsed.type === 'error') {
      job.stderr = `${job.stderr}\nERROR: ${parsed.message}`.slice(-4000)
    }
  }

  function wire(job, child) {
    const buffers = new WeakMap()
    const onData = (stream) => {
      stream.setEncoding?.('utf8')
      stream.on('data', (chunk) => {
        const prev = buffers.get(stream) ?? ''
        const parts = `${prev}${chunk}`.split(/\r\n|\n|\r/)
        buffers.set(stream, parts.pop() ?? '')
        for (const line of parts) consume(job, line)
      })
    }
    if (child.stdout) onData(child.stdout)
    if (child.stderr) {
      onData(child.stderr)
      child.stderr.on('data', (chunk) => {
        job.stderr = `${job.stderr}${chunk}`.slice(-8000)
      })
    }
    child.on('error', (error) => {
      job.stderr = error.message
      finish(job, 1)
    })
    child.on('close', (code) => finish(job, code))
  }

  async function start({ url, quality, filename, ip }) {
    if (!tools?.ytdlp || !tools?.ffmpeg) {
      return { status: 503, body: { message: 'The downloader is still getting ready.' } }
    }
    const chosen = normalizeQuality(quality)
    if (!chosen) return { status: 400, body: { message: 'Choose a quality from the list.' } }
    const checked = await resolveUrl(url)
    if (!checked.ok) return { status: 400, body: { message: checked.message } }
    if (!allowHit(hits, ip || 'local', now())) {
      return { status: 429, body: { message: 'Too many downloads from this network. Wait a few minutes.' } }
    }
    if (activeCount() >= maxActive) {
      return { status: 429, body: { message: 'Too many downloads are already running.' } }
    }
    const id = randomUUID()
    const dir = path.join(root, id)
    await fs.mkdir(dir, { recursive: true })
    const safe = sanitizeFilename(filename)
    const ext = extensionFor(chosen)
    const output = safe ? path.join(dir, `${safe}.%(ext)s`) : path.join(dir, '%(title).120B.%(ext)s')
    const args = buildArgs({
      url: checked.url,
      quality: chosen,
      output,
      ffmpegPath: tools.ffmpegLocation,
    })
    const job = {
      id,
      dir,
      status: 'downloading',
      percent: 0,
      speed: '',
      message: 'Starting',
      filename: safe ? `${safe}.${ext}` : '',
      file: '',
      stderr: '',
      listeners: new Set(),
      cancelled: false,
      settled: false,
      createdAt: now(),
      child: null,
    }
    jobs.set(id, job)
    const child = spawnProcess(tools.ytdlp, args, { cwd: dir, windowsHide: true })
    job.child = child
    wire(job, child)
    job.timer = setTimeout(() => {
      if (!job.settled) {
        job.stderr = 'ERROR: timed out'
        job.cancelled = false
        child.kill('SIGTERM')
      }
    }, 12 * 60 * 1000)
    return { status: 202, body: { id } }
  }

  function get(id) {
    if (!ID.test(id)) return null
    const job = jobs.get(id)
    return job ? snapshot(job) : null
  }

  function attach(id, res) {
    const job = ID.test(id) ? jobs.get(id) : null
    if (!job) return false
    job.listeners.add(res)
    push(job)
    return true
  }

  function detach(id, res) {
    jobs.get(id)?.listeners.delete(res)
  }

  function cancel(id) {
    const job = ID.test(id) ? jobs.get(id) : null
    if (!job || job.settled) return false
    job.cancelled = true
    clearTimeout(job.timer)
    job.child?.kill('SIGTERM')
    return true
  }

  async function file(id) {
    const job = ID.test(id) ? jobs.get(id) : null
    if (!job || job.status !== 'done') return null
    const filePath = job.file || (await outputFile(job))
    if (!filePath) return null
    const stat = await fs.stat(filePath).catch(() => null)
    if (!stat?.isFile() || stat.size === 0) return null
    return {
      path: filePath,
      size: stat.size,
      filename: job.filename || path.basename(filePath),
      disposition: contentDisposition(job.filename || path.basename(filePath)),
      release: () => fs.rm(job.dir, { recursive: true, force: true }).catch(() => {}),
    }
  }

  async function probe(url, run) {
    const checked = await resolveUrl(url)
    if (!checked.ok) return { status: 400, body: { message: checked.message } }
    if (!tools?.ytdlp) return { status: 503, body: { message: 'The downloader is still getting ready.' } }
    const exec = run ?? probeWithSpawn
    try {
      const payload = await exec(tools.ytdlp, checked.url)
      return { status: 200, body: payload }
    } catch (error) {
      return { status: 502, body: { message: humanizeError(error?.stderr || error?.message || '') } }
    }
  }

  function sweep(maxAgeMs = 20 * 60 * 1000) {
    const cutoff = now() - maxAgeMs
    for (const [id, job] of jobs) {
      if (job.createdAt > cutoff) continue
      if (!job.settled) job.child?.kill('SIGTERM')
      jobs.delete(id)
      fs.rm(job.dir, { recursive: true, force: true }).catch(() => {})
    }
  }

  function stopAll() {
    for (const job of jobs.values()) {
      clearTimeout(job.timer)
      job.cancelled = true
      job.child?.kill('SIGTERM')
    }
  }

  return { start, get, attach, detach, cancel, file, probe, sweep, stopAll, jobs }
}

function probeWithSpawn(bin, url) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-J', '--no-warnings', '--no-playlist', '--skip-download', '--', url], {
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGTERM'), 25_000)
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) {
        const error = new Error('probe failed')
        error.stderr = stderr || stdout
        reject(error)
        return
      }
      try {
        const json = JSON.parse(stdout)
        resolve({
          title: typeof json.title === 'string' && json.title.trim() ? json.title.trim() : 'Untitled',
          duration: typeof json.duration === 'number' ? json.duration : null,
        })
      } catch {
        reject(new Error('Could not read the video details.'))
      }
    })
  })
}

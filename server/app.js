import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')

const TYPES = {
  '.mp4': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
}

export function createApp({ jobs, tools }) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(express.json({ limit: '32kb' }))
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    next()
  })

  app.get('/api/health', (_req, res) => {
    const ready = Boolean(tools.ytdlp && tools.ffmpeg)
    res.status(ready ? 200 : 503).json({
      ok: ready,
      ytdlp: Boolean(tools.ytdlp),
      ffmpeg: Boolean(tools.ffmpeg),
      status: tools.status || (ready ? 'ready' : 'starting'),
    })
  })

  app.post('/api/probe', async (req, res, next) => {
    try {
      const result = await jobs.probe(req.body?.url)
      res.status(result.status).json(result.body)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/jobs', async (req, res, next) => {
    try {
      const result = await jobs.start({
        url: req.body?.url,
        quality: req.body?.quality,
        filename: req.body?.filename,
        startAt: req.body?.start,
        endAt: req.body?.end,
        ip: req.ip || req.socket.remoteAddress || 'local',
      })
      res.status(result.status).json(result.body)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/jobs/:id', (req, res) => {
    const job = jobs.get(req.params.id)
    if (!job) return res.status(404).json({ message: 'That download is gone.' })
    res.json(job)
  })

  app.get('/api/jobs/:id/events', (req, res) => {
    if (!jobs.get(req.params.id)) return res.status(404).json({ message: 'That download is gone.' })
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders?.()
    jobs.attach(req.params.id, res)
    const beat = setInterval(() => res.write(': keep-alive\n\n'), 15000)
    req.on('close', () => {
      clearInterval(beat)
      jobs.detach(req.params.id, res)
    })
  })

  app.get('/api/jobs/:id/file', async (req, res, next) => {
    try {
      const file = await jobs.file(req.params.id)
      if (!file) return res.status(404).json({ message: 'That file is not ready.' })
      res.setHeader('Content-Type', TYPES[path.extname(file.filename).toLowerCase()] || 'application/octet-stream')
      res.setHeader('Content-Disposition', file.disposition)
      res.setHeader('Accept-Ranges', 'bytes')
      res.setHeader('Cache-Control', 'private, no-transform')
      res.setHeader('X-Accel-Buffering', 'no')
      file.open?.()
      const release = () => file.release?.()
      let start = 0
      let end = file.size - 1
      const range = req.headers.range
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (!match || (match[1] === '' && match[2] === '')) {
          file.release?.()
          return res.status(416).setHeader('Content-Range', `bytes */${file.size}`).end()
        }
        start = match[1] === '' ? Math.max(0, file.size - Number(match[2])) : Number(match[1])
        end = match[2] === '' || match[1] === '' ? file.size - 1 : Number(match[2])
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= file.size) {
          file.release?.()
          return res.status(416).setHeader('Content-Range', `bytes */${file.size}`).end()
        }
        end = Math.min(end, file.size - 1)
        res.status(206)
        res.setHeader('Content-Range', `bytes ${start}-${end}/${file.size}`)
        res.setHeader('Content-Length', String(end - start + 1))
      } else {
        res.setHeader('Content-Length', String(file.size))
      }
      const stream = fs.createReadStream(file.path, { start, end })
      stream.on('error', () => {
        release()
        if (!res.headersSent) res.status(500).end()
        else res.destroy()
      })
      res.on('close', release)
      stream.pipe(res)
    } catch (error) {
      next(error)
    }
  })

  app.delete('/api/jobs/:id', (req, res) => {
    if (!jobs.cancel(req.params.id)) return res.status(404).json({ message: 'That download is gone.' })
    res.json({ ok: true })
  })

  app.use(express.static(publicDir, { index: 'index.html' }))
  app.use((error, _req, res, _next) => {
    console.error(error)
    if (res.headersSent) return
    res.status(500).json({ message: 'Something went wrong on the server.' })
  })
  return app
}

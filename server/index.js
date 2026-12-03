import os from 'node:os'
import path from 'node:path'
import { createApp } from './app.js'
import { createJobs } from './jobs.js'
import { ensureTools } from './tools.js'

const tools = { ytdlp: '', ffmpeg: '', ffmpegLocation: '', status: 'starting' }
const root = process.env.MARLOW_TMP || path.join(os.tmpdir(), 'marlow')
const jobs = createJobs({ tools, root })
const app = createApp({ jobs, tools })

const port = Number(process.env.PORT || 8080)
const host = '0.0.0.0'
const binDir = path.join(root, 'bin')

ensureTools(tools, binDir)
  .catch((error) => {
    tools.status = error instanceof Error ? error.message : 'The downloader could not be prepared.'
    console.error(tools.status)
  })
  .finally(() => {
    const server = app.listen(port, host, () => {
      console.log(`Marlow listening on http://${host}:${port}`)
    })
    const sweep = setInterval(() => jobs.sweep(), 60_000)
    sweep.unref?.()
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.on(signal, () => {
        clearInterval(sweep)
        jobs.stopAll()
        server.close(() => process.exit(0))
      })
    }
  })

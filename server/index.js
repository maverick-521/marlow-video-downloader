import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createApp } from './app.js'
import { writeCookies } from './cookies.js'
import { createJobs } from './jobs.js'
import { ensureTools } from './tools.js'

const tools = {
  ytdlp: '',
  ffmpeg: '',
  ffmpegLocation: '',
  status: 'starting',
  cookiesPath: '',
  playerClient: process.env.YTDLP_PLAYER_CLIENT ?? 'mweb,tv,web_safari,android_vr,ios',
  poToken: process.env.YTDLP_PO_TOKEN || '',
  deno: process.env.DENO_PATH || '',
  pluginDir: process.env.YTDLP_PLUGIN_DIR || '',
  potBase: process.env.BGUTIL_BASE_URL || '',
}
const root = process.env.MARLOW_TMP || path.join(os.tmpdir(), 'marlow')
const jobs = createJobs({ tools, root })
const app = createApp({ jobs, tools })

const port = Number(process.env.PORT || 8080)
const host = process.env.HOST || '0.0.0.0'
const binDir = path.join(root, 'bin')
await fs.mkdir(root, { recursive: true })

Promise.all([
  ensureTools(tools, binDir).catch((error) => {
    tools.status = error instanceof Error ? error.message : 'The downloader could not be prepared.'
    console.error(tools.status)
  }),
  writeCookies(process.env.YTDLP_COOKIES, path.join(root, 'cookies.txt'))
    .then((file) => {
      tools.cookiesPath = file || ''
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : 'YTDLP_COOKIES could not be read.')
    }),
]).finally(() => {
    const server = app.listen(port, host, () => {
      server.requestTimeout = 0
      server.headersTimeout = 0
      server.timeout = 0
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

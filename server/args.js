import { PROGRESS_TEMPLATE } from './progress.js'

export function formatSelector(quality) {
  if (quality === '1080') return 'bv*[height<=1080]+ba/b[height<=1080]/b[height<=1080]/b'
  if (quality === '720') return 'bv*[height<=720]+ba/b[height<=720]/b[height<=720]/b'
  return 'bv*+ba/b'
}

export function playlistFlags(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return ['--no-playlist']
  }
  const path = parsed.pathname.toLowerCase()
  const list = parsed.searchParams.get('list')
  const video = parsed.searchParams.get('v')
  const playlistPath = /\/playlists?(\/|$)/.test(path)
  if (playlistPath || (list && !video)) return ['--yes-playlist', '--playlist-items', '1']
  return ['--no-playlist']
}

export function youtubeExtractorArgs(client, poToken) {
  const clean = (value) => String(value ?? '').replace(/[\r\n]/g, '').trim()
  const parts = []
  const clients = clean(client)
  const token = clean(poToken)
  if (clients) parts.push(`player_client=${clients}`)
  if (token) parts.push(`po_token=${token}`)
  if (!parts.length) return []
  return ['--extractor-args', `youtube:${parts.join(';')}`]
}

export function probeArgs(url, tools = {}) {
  return [
    '-J',
    '--no-warnings',
    '--skip-download',
    ...playlistFlags(url),
    ...(tools.cookiesPath ? ['--cookies', tools.cookiesPath] : []),
    ...youtubeExtractorArgs(tools.playerClient, tools.poToken),
    '--',
    url,
  ]
}

export function isYouTube(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === 'youtu.be' || host.endsWith('.youtu.be') || host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')
  } catch {
    return false
  }
}

export const YOUTUBE_CLIENTS = 'mweb,tv,web_safari,android_vr,ios'

export function buildArgs({ url, quality, output, ffmpegPath, cookiesPath, playerClient, poToken, jsRuntime, pluginDir, potBase, section }) {
  const args = [
    '--no-colors',
    '--newline',
    '--no-part',
    '--retries',
    '10',
    '--fragment-retries',
    '10',
    '--socket-timeout',
    '120',
    ...playlistFlags(url),
    '--progress-template',
    PROGRESS_TEMPLATE,
  ]
  if (ffmpegPath) args.push('--ffmpeg-location', ffmpegPath)
  if (jsRuntime) args.push('--js-runtimes', `deno:${jsRuntime}`)
  if (pluginDir) args.push('--plugin-dirs', pluginDir)
  if (cookiesPath) args.push('--cookies', cookiesPath)
  if (potBase) args.push('--extractor-args', `youtubepot-bgutilhttp:base_url=${potBase}`)
  args.push(...youtubeExtractorArgs(playerClient, poToken))
  if (section) args.push('--download-sections', section)
  if (quality === 'audio') {
    args.push('-f', 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '0')
  } else {
    args.push('-f', formatSelector(quality), '--merge-output-format', 'mp4')
  }
  args.push('-o', output, '--', url)
  return args
}

export function parseProgress(input) {
  const line = String(input).replace(/\u001b\[[0-9;]*m/g, '').trim()
  if (!line) return null
  const marker = line.indexOf('MARLOW|')
  if (marker !== -1) {
    const [pct, speed, eta] = line.slice(marker + 'MARLOW|'.length).split('|')
    const percent = Number(String(pct ?? '').replace('%', '').trim())
    if (!Number.isFinite(percent)) return null
    return {
      type: 'progress',
      percent: Math.max(0, Math.min(100, percent)),
      speed: clean(speed),
      eta: clean(eta),
    }
  }
  const generic = line.match(/\[download\]\s+([\d.]+)%/i)
  if (generic) {
    return { type: 'progress', percent: Math.max(0, Math.min(100, Number(generic[1]))), speed: '', eta: '' }
  }
  if (/\[merger\]|merging formats/i.test(line)) return { type: 'status', status: 'Merging' }
  if (/\[extractaudio\]/i.test(line)) return { type: 'status', status: 'Extracting audio' }
  const error = line.match(/^ERROR:\s*(.+)$/i)
  if (error) return { type: 'error', message: error[1].trim() }
  return null
}

function clean(value) {
  const token = String(value ?? '').trim()
  if (!token || token === 'NA' || /^unknown/i.test(token)) return ''
  return token
}

export function humanizeError(output) {
  const text = String(output ?? '').replace(/\u001b\[[0-9;]*m/g, '')
  if (/drm/i.test(text)) return 'This video is locked with DRM.'
  if (/private video/i.test(text)) return 'This video is private.'
  if (/sign in|not a bot|you.?re human|login required/i.test(text)) return 'YouTube is blocking downloads from this server.'
  if (/playlist does not exist|no (videos|entries)|empty playlist/i.test(text)) return 'That playlist has no videos to save.'
  if (/unsupported url|no suitable extractor|unable to extract/i.test(text)) return 'This link is not supported.'
  if (/not available in your country|unavailable in your country|geo.?restrict/i.test(text)) return 'This video is not available in your country.'
  if (/age[- ]restricted|confirm your age/i.test(text)) return 'This video is age-restricted.'
  if (/unavailable|has been removed/i.test(text)) return 'This video is unavailable.'
  if (/requested format is not available|no video formats/i.test(text)) return 'That quality is not available. Try Max.'
  if (/ffmpeg|ffprobe/i.test(text) && /not found/i.test(text)) return 'ffmpeg is not available yet.'
  if (/429|too many requests/i.test(text)) return 'The site asked us to slow down. Try again in a minute.'
  if (/timed out|timeout|connection reset|unable to download/i.test(text)) return 'The connection failed before the file finished.'
  return 'The download stopped before it finished.'
}

export const PROGRESS_TEMPLATE =
  'download:MARLOW|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s'

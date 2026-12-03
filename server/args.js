import { PROGRESS_TEMPLATE } from './progress.js'

export function formatSelector(quality) {
  if (quality === '1080') return 'bv*[height<=1080]+ba/b[height<=1080]/b[height<=1080]'
  if (quality === '720') return 'bv*[height<=720]+ba/b[height<=720]/b[height<=720]'
  return 'bv*+ba/b'
}

export function buildArgs({ url, quality, output, ffmpegPath }) {
  const args = ['--no-colors', '--newline', '--no-playlist', '--progress-template', PROGRESS_TEMPLATE]
  if (ffmpegPath) args.push('--ffmpeg-location', ffmpegPath)
  if (quality === 'audio') {
    args.push('-f', 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '0')
  } else {
    args.push('-f', formatSelector(quality), '--merge-output-format', 'mp4')
  }
  args.push('-o', output, '--', url)
  return args
}

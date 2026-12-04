import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createProgressTracker, humanizeError, parseProgress } from './progress.js'
import { buildArgs, formatSelector, playlistFlags, youtubeExtractorArgs } from './args.js'
import { allowHit } from './limit.js'

describe('parseProgress', () => {
  it('reads the template and the default yt-dlp line', () => {
    assert.deepEqual(parseProgress('MARLOW|  42.0%|  1.25MiB/s|00:12'), {
      type: 'progress',
      percent: 42,
      speed: '1.25MiB/s',
      eta: '00:12',
    })
    assert.equal(parseProgress('[download]  12.5% of 10.00MiB at 1.00MiB/s ETA 00:08')?.percent, 12.5)
    assert.equal(parseProgress('[Merger] Merging formats into "out.mp4"')?.status, 'Merging')
    assert.equal(parseProgress('[ExtractAudio] Destination: out.mp3')?.status, 'Extracting audio')
    assert.equal(parseProgress('ERROR: Private video')?.message, 'Private video')
    assert.equal(parseProgress('nothing'), null)
  })
})

describe('humanizeError', () => {
  it('turns known yt-dlp failures into one sentence', () => {
    assert.match(humanizeError('ERROR: This video is DRM protected'), /DRM/)
    assert.match(humanizeError('ERROR: Sign in to confirm you’re not a bot'), /blocking downloads from this server/)
    assert.match(humanizeError('ERROR: Unsupported URL: https://example.test'), /not supported/)
    assert.match(humanizeError('ERROR: requested format is not available'), /Try Max/)
    assert.match(humanizeError('ERROR: ffmpeg not found'), /ffmpeg/)
    assert.match(humanizeError('ERROR: unable to download video data: Connection reset'), /connection failed/)
    assert.match(humanizeError('ERROR: This playlist does not exist'), /no videos/)
    assert.match(humanizeError('ERROR: Video unavailable in your country'), /not available in your country/)
  })
})

describe('buildArgs', () => {
  it('asks for the highest picture and audio, merged to mp4', () => {
    assert.equal(formatSelector('max'), 'bv*+ba/b')
    assert.match(formatSelector('1080'), /height<=1080/)
    const args = buildArgs({ url: 'https://example.com/watch?v=1&x=;rm', quality: 'max', output: '/tmp/out.%(ext)s' })
    assert.equal(args.at(-1), 'https://example.com/watch?v=1&x=;rm')
    assert.equal(args.at(-2), '--')
    assert.equal(args[args.indexOf('-f') + 1], 'bv*+ba/b')
    assert.equal(args[args.indexOf('--merge-output-format') + 1], 'mp4')
    assert.equal(args.includes('--no-playlist'), true)
    assert.equal(args[args.indexOf('--socket-timeout') + 1], '120')
    const clip = buildArgs({ url: 'https://example.com/a', quality: '720', output: '/tmp/a.%(ext)s', section: '*90-120' })
    assert.equal(clip[clip.indexOf('--download-sections') + 1], '*90-120')
    const audio = buildArgs({ url: 'https://example.com/a', quality: 'audio', output: '/tmp/a.%(ext)s' })
    assert.equal(audio[audio.indexOf('--audio-format') + 1], 'mp3')
    assert.equal(audio.includes('--merge-output-format'), false)
    assert.deepEqual(playlistFlags('https://www.youtube.com/playlist?list=PL1'), ['--yes-playlist', '--playlist-items', '1'])
    assert.deepEqual(playlistFlags('https://www.youtube.com/watch?v=abc&list=PL1'), ['--no-playlist'])
    const saved = buildArgs({
      url: 'https://www.youtube.com/watch?v=abc',
      quality: 'max',
      output: '/tmp/out.%(ext)s',
      cookiesPath: '/tmp/cookies.txt',
      playerClient: 'web_safari',
      poToken: 'mweb.gvs+token',
    })
    assert.equal(saved[saved.indexOf('--cookies') + 1], '/tmp/cookies.txt')
    assert.equal(saved[saved.indexOf('--extractor-args') + 1], 'youtube:player_client=web_safari;po_token=mweb.gvs+token')
    assert.deepEqual(youtubeExtractorArgs('', ''), [])
  })
})

describe('allowHit', () => {
  it('stops after the window is full', () => {
    const store = new Map()
    for (let i = 0; i < 8; i += 1) assert.equal(allowHit(store, '1.1.1.1', 1_000 + i), true)
    assert.equal(allowHit(store, '1.1.1.1', 1_008), false)
    assert.equal(allowHit(store, '1.1.1.1', 1_000 + 10 * 60 * 1000), true)
  })
})

describe('createProgressTracker', () => {
  it('never goes backwards across separate video and audio streams', () => {
    const t = createProgressTracker()
    t.line('[info] abc: Downloading 1 format(s): 137+140')
    t.line('[download] Destination: out.f137.mp4')
    const seen = [t.percent(5), t.percent(60), t.percent(100)]
    t.line('[download] Destination: out.f140.m4a')
    seen.push(t.percent(10), t.percent(100))
    for (let i = 1; i < seen.length; i += 1) assert.ok(seen[i] >= seen[i - 1], seen.join(','))
    assert.equal(seen[2], 85)
    assert.equal(seen.at(-1), 99)
  })
  it('handles a single stream', () => {
    const t = createProgressTracker()
    t.line('[info] abc: Downloading 1 format(s): 18')
    t.line('[download] Destination: out.mp4')
    assert.equal(t.percent(50), 50)
  })
})

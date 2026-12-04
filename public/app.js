const form = document.querySelector('#form')
const urlInput = document.querySelector('#url')
const nameInput = document.querySelector('#filename')
const go = document.querySelector('#go')
const pct = document.querySelector('#pct')
const icon = go.querySelector('.icon')
const ring = go.querySelector('.ring__value')
const status = document.querySelector('#status')
const paste = document.querySelector('#paste')
const qualities = [...document.querySelectorAll('[data-quality]')]

const CIRC = 295.31
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
let quality = 'max'
let mode = 'idle'
let jobId = ''
let source = null
let holding = false
let fromPointer = false
let busy = false

function setStatus(text, isError = false) {
  status.textContent = text
  status.classList.toggle('is-error', isError)
}

function setMode(next) {
  mode = next
  go.classList.toggle('is-working', next === 'working')
  go.classList.toggle('is-done', next === 'done')
  const showPct = next === 'working' || next === 'done'
  pct.hidden = !showPct
  icon.style.display = showPct ? 'none' : ''
  go.setAttribute('aria-label', next === 'working' ? 'Cancel' : 'Download')
}

function setProgress(percent) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0))
  pct.textContent = String(Math.round(value))
  ring.style.strokeDashoffset = String(CIRC * (1 - value / 100))
}

function paint(message) {
  if (message.status === 'done') {
    setProgress(100)
    setMode('done')
    setStatus('Saved')
    return
  }
  if (message.status === 'failed' || message.status === 'cancelled') {
    setMode('idle')
    setProgress(0)
    setStatus(message.message || 'The download stopped before it finished.', message.status === 'failed')
    return
  }
  setMode('working')
  setProgress(message.percent || 0)
  if (message.message === 'Merging' || message.message === 'Extracting audio' || message.message === 'Starting') {
    setStatus(message.message === 'Starting' ? 'Starting' : message.message)
  } else if (message.speed) {
    setStatus(message.speed)
  } else {
    setStatus('Downloading')
  }
}

function youtubeId(value) {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) return url.pathname.split('/').filter(Boolean)[0] || ''
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) return url.searchParams.get('v') || ''
  } catch {
    /* not a url */
  }
  return ''
}

async function browserYouTube(pageUrl) {
  const id = youtubeId(pageUrl)
  if (!id) return false
  setStatus('Trying from this browser')
  const response = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      videoId: id,
      context: { client: { clientName: 'WEB', clientVersion: '2.20241120.01.00', hl: 'en' } },
    }),
  })
  if (!response.ok) return false
  const data = await response.json()
  if (data?.playabilityStatus?.status && data.playabilityStatus.status !== 'OK') return false
  const formats = [...(data?.streamingData?.formats || []), ...(data?.streamingData?.adaptiveFormats || [])]
  const combined = formats.filter((format) => format.url && /video/i.test(format.mimeType || '') && format.audioQuality)
  combined.sort((a, b) => (b.height || 0) - (a.height || 0) || (b.bitrate || 0) - (a.bitrate || 0))
  const best = combined[0]
  if (!best?.url) return false
  setProgress(100)
  setMode('done')
  setStatus('Saved')
  const title = data?.videoDetails?.title || 'video'
  saveFile(best.url, `${title}.mp4`)
  return true
}

function saveFile(href, filename) {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (ios) {
    window.location.assign(href)
    return
  }
  const link = document.createElement('a')
  link.href = href
  if (filename) link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

async function start() {
  if (busy || mode === 'working') return
  busy = true
  const url = urlInput.value.trim()
  if (!url) {
    busy = false
    setStatus('Paste a video link.', true)
    urlInput.focus()
    return
  }
  setMode('working')
  setProgress(0)
  setStatus('Starting')
  let created
  try {
    created = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          url,
          quality,
          filename: nameInput.value,
          start: document.querySelector('#start').value,
          end: document.querySelector('#end').value,
        }),
    })
  } catch {
    busy = false
    setMode('idle')
    setStatus('The server did not answer.', true)
    return
  }
  const body = await created.json().catch(() => ({}))
  if (!created.ok) {
    busy = false
    setMode('idle')
    setProgress(0)
    setStatus(body.message || 'The download did not start.', true)
    return
  }
  jobId = body.id
  listen(jobId)
}

function listen(id) {
  source?.close()
  source = new EventSource(`/api/jobs/${id}/events`)
  const onEvent = async (event) => {
    const data = JSON.parse(event.data)
    paint(data)
    if (data.status === 'done') {
      source.close()
      busy = false
      saveFile(`/api/jobs/${id}/file`, data.filename)
    }
    if (data.status === 'failed' || data.status === 'cancelled') {
      source.close()
      busy = false
      if (data.status === 'failed' && /blocking downloads from this server/i.test(data.message || '')) {
        const saved = await browserYouTube(urlInput.value).catch(() => false)
        if (saved) return
      }
    }
  }
  source.addEventListener('progress', onEvent)
  source.addEventListener('done', onEvent)
  source.addEventListener('failed', onEvent)
}

async function cancel() {
  busy = false
  if (!jobId) return
  source?.close()
  await fetch(`/api/jobs/${jobId}`, { method: 'DELETE' }).catch(() => {})
  jobId = ''
  setMode('idle')
  setProgress(0)
  setStatus('Cancelled.')
}

function launch() {
  if (mode === 'working') return
  if (!reduceMotion) {
    go.classList.remove('is-holding')
    go.classList.add('is-pop')
    window.setTimeout(() => go.classList.remove('is-pop'), 700)
  }
  start()
}

go.addEventListener('pointerdown', (event) => {
  if (mode === 'working' || (event.button != null && event.button !== 0)) return
  holding = true
  if (!reduceMotion) go.classList.add('is-holding')
  go.setPointerCapture?.(event.pointerId)
})

go.addEventListener('pointerup', () => {
  if (!holding) return
  holding = false
  go.classList.remove('is-holding')
  fromPointer = true
  launch()
})

go.addEventListener('pointercancel', () => {
  holding = false
  go.classList.remove('is-holding')
})

form.addEventListener('submit', (event) => {
  event.preventDefault()
  if (fromPointer) {
    fromPointer = false
    return
  }
  if (mode === 'working') cancel()
  else launch()
})

paste.addEventListener('click', async () => {
  try {
    const text = (await navigator.clipboard.readText()).trim()
    if (!text) {
      setStatus('The clipboard is empty.', true)
      return
    }
    urlInput.value = text
    urlInput.focus()
  } catch {
    setStatus('Clipboard is blocked. Paste with the keyboard.', true)
  }
})

for (const button of qualities) {
  button.addEventListener('click', () => {
    quality = button.dataset.quality
    for (const item of qualities) item.setAttribute('aria-pressed', String(item === button))
  })
}

for (const glass of document.querySelectorAll('.glass')) {
  glass.addEventListener('pointermove', (event) => {
    const rect = glass.getBoundingClientRect()
    glass.style.setProperty('--mx', `${((event.clientX - rect.left) / rect.width) * 100}%`)
    glass.style.setProperty('--my', `${((event.clientY - rect.top) / rect.height) * 100}%`)
  })
}

fetch('/api/health')
  .then((response) => response.json())
  .then((body) => {
    if (!body.ok) setStatus(body.status === 'ready' ? '' : 'Getting the downloader ready.')
  })
  .catch(() => {})

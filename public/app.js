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
let quality = 'max'
let mode = 'idle'
let jobId = ''
let source = null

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

async function start() {
  const url = urlInput.value.trim()
  if (!url) {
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
      body: JSON.stringify({ url, quality, filename: nameInput.value }),
    })
  } catch {
    setMode('idle')
    setStatus('The server did not answer.', true)
    return
  }
  const body = await created.json().catch(() => ({}))
  if (!created.ok) {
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
  const onEvent = (event) => {
    const data = JSON.parse(event.data)
    paint(data)
    if (data.status === 'done') {
      source.close()
      const link = document.createElement('a')
      link.href = `/api/jobs/${id}/file`
      link.rel = 'noopener'
      document.body.appendChild(link)
      link.click()
      link.remove()
    }
    if (data.status === 'failed' || data.status === 'cancelled') source.close()
  }
  source.addEventListener('progress', onEvent)
  source.addEventListener('done', onEvent)
  source.addEventListener('failed', onEvent)
}

async function cancel() {
  if (!jobId) return
  source?.close()
  await fetch(`/api/jobs/${jobId}`, { method: 'DELETE' }).catch(() => {})
  setMode('idle')
  setProgress(0)
  setStatus('Cancelled.')
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  if (mode === 'working') cancel()
  else start()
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

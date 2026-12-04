import { lookup } from 'node:dns/promises'
import net from 'node:net'

const PRIVATE_MESSAGE = 'That link points at a private network.'

export function isPrivateAddress(address) {
  const ip = String(address).toLowerCase().replace(/^\[|\]$/g, '')
  if (ip.startsWith('::ffff:')) return isPrivateAddress(ip.slice('::ffff:'.length))
  if (ip === '::1' || ip === '::') return true
  if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true
  const match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!match) return false
  const parts = match.slice(1).map(Number)
  if (parts.some((part) => part > 255)) return false
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

async function defaultLookup(host) {
  if (net.isIP(host)) return [{ address: host, family: net.isIP(host) }]
  return lookup(host, { all: true, verbatim: true })
}

export async function assertPublicHttpUrl(input, resolve = defaultLookup) {
  if (typeof input !== 'string' || !input.trim()) return { ok: false, message: 'Paste a video link.' }
  const trimmed = input.trim()
  if (trimmed.length > 2000) return { ok: false, message: 'That link is too long.' }
  if (/\s/.test(trimmed)) return { ok: false, message: 'Paste one link.' }
  let url
  try {
    url = new URL(trimmed)
  } catch {
    return { ok: false, message: 'That does not look like a link.' }
  }
  if (url.username || url.password) return { ok: false, message: 'Links with a username or password are not accepted.' }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, message: 'Only http and https links can be saved.' }
  }
  const host = url.hostname.replace(/\.$/, '').replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host.includes('%')) return { ok: false, message: 'That link has no host.' }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, message: PRIVATE_MESSAGE }
  }
  if (net.isIP(host) && isPrivateAddress(host)) return { ok: false, message: PRIVATE_MESSAGE }
  let records
  try {
    records = await resolve(host)
  } catch {
    return { ok: false, message: 'That link could not be resolved.' }
  }
  const list = Array.isArray(records) ? records : [records]
  if (!list.length || list.some((record) => isPrivateAddress(record.address))) {
    return { ok: false, message: PRIVATE_MESSAGE }
  }
  return { ok: true, url: url.toString(), host }
}

export function normalizeQuality(value) {
  if (value == null || value === '' || value === 'max') return 'max'
  if (value === '1080' || value === '720' || value === 'audio') return value
  return null
}

export function sanitizeFilename(input) {
  if (typeof input !== 'string') return ''
  let name = input.replace(/[\u0000-\u001f]/g, ' ').replace(/[\\/]/g, ' ')
  name = name.replace(/[<>:"|?*%]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+/, '')
  name = name.replace(/\.(mp4|mkv|webm|m4a|mp3)$/i, '').trim()
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) name = ''
  const chars = [...name]
  if (chars.length > 80) name = chars.slice(0, 80).join('').trim()
  return name
}

export function contentDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

export function extensionFor(quality) {
  return quality === 'audio' ? 'mp3' : 'mp4'
}

export function parseClock(value) {
  if (value == null || String(value).trim() === '') return null
  const text = String(value).trim()
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text)
  const parts = text.split(':').map((part) => Number(part))
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return undefined
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] * 3600 + parts[1] * 60 + parts[2]
}

export function sectionSpec(start, end) {
  const from = parseClock(start)
  const to = parseClock(end)
  if (from === undefined || to === undefined) return { ok: false, message: 'Use a time like 1:30 or 1:02:00.' }
  if (from == null && to == null) return { ok: true, spec: '' }
  if (from != null && to != null && to <= from) return { ok: false, message: 'The end time has to be after the start.' }
  const left = from == null ? 0 : from
  const right = to == null ? 'inf' : to
  return { ok: true, spec: `*${left}-${right}` }
}

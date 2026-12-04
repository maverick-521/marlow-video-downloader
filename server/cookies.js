import fs from 'node:fs/promises'

export function decodeCookies(value) {
  if (value == null || !String(value).trim()) return null
  let buf
  try {
    buf = Buffer.from(String(value).trim(), 'base64')
  } catch {
    throw new Error('YTDLP_COOKIES could not be read.')
  }
  if (!buf.length || buf.length > 2_000_000 || buf.includes(0)) {
    throw new Error('YTDLP_COOKIES could not be read.')
  }
  return buf
}

export async function writeCookies(value, file) {
  const buf = decodeCookies(value)
  if (!buf) return ''
  await fs.writeFile(file, buf, { mode: 0o600 })
  await fs.chmod(file, 0o600)
  return file
}

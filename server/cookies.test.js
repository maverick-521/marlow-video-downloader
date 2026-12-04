import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { decodeCookies, writeCookies } from './cookies.js'

describe('cookies', () => {
  it('ignores an empty value and rejects junk', () => {
    assert.equal(decodeCookies(''), null)
    assert.equal(decodeCookies(undefined), null)
    assert.throws(() => decodeCookies(Buffer.from('a\0b').toString('base64')))
  })

  it('writes a private file and does not echo the contents', async () => {
    const secret = '# Netscape HTTP Cookie File\n.example.com\tTRUE\t/\tFALSE\t0\tname\tvalue\n'
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'marlow-cookies-'))
    const file = path.join(dir, 'cookies.txt')
    const written = await writeCookies(Buffer.from(secret).toString('base64'), file)
    assert.equal(written, file)
    assert.equal(await fs.readFile(file, 'utf8'), secret)
    const mode = (await fs.stat(file)).mode & 0o777
    assert.equal(mode, 0o600)
    await fs.rm(dir, { recursive: true, force: true })
  })
})
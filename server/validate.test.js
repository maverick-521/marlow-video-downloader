import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  assertPublicHttpUrl,
  contentDisposition,
  isPrivateAddress,
  normalizeQuality,
  sanitizeFilename,
  sectionSpec,
} from './validate.js'

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }]

describe('isPrivateAddress', () => {
  it('blocks loopback, lan, link-local, and mapped ipv6', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.10', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1']) {
      assert.equal(isPrivateAddress(ip), true, ip)
    }
    assert.equal(isPrivateAddress('::ffff:127.0.0.1'), true)
    assert.equal(isPrivateAddress('8.8.8.8'), false)
    assert.equal(isPrivateAddress('93.184.216.34'), false)
  })
})

describe('assertPublicHttpUrl', () => {
  it('accepts a public https link', async () => {
    const result = await assertPublicHttpUrl('https://www.youtube.com/watch?v=BaW_jenozKc', publicLookup)
    assert.equal(result.ok, true)
    if (result.ok) assert.equal(result.host, 'www.youtube.com')
  })

  it('rejects non-http, empty, private, and unresolved hosts', async () => {
    assert.equal((await assertPublicHttpUrl('')).message, 'Paste a video link.')
    assert.equal((await assertPublicHttpUrl('javascript:alert(1)')).message, 'Only http and https links can be saved.')
    assert.equal((await assertPublicHttpUrl('file:///etc/passwd')).message, 'Only http and https links can be saved.')
    assert.equal((await assertPublicHttpUrl('http://user:pass@example.com/a', publicLookup)).message, 'Links with a username or password are not accepted.')
    assert.equal((await assertPublicHttpUrl('http://127.0.0.1/video')).message, 'That link points at a private network.')
    assert.equal((await assertPublicHttpUrl('http://localhost/video')).message, 'That link points at a private network.')
    assert.equal((await assertPublicHttpUrl('http://metadata.google.internal/')).message, 'That link points at a private network.')
    assert.equal((await assertPublicHttpUrl('http://10.0.0.5/a')).message, 'That link points at a private network.')
    const hidden = await assertPublicHttpUrl('https://video.example/watch', async () => [{ address: '127.0.0.1', family: 4 }])
    assert.equal(hidden.message, 'That link points at a private network.')
    const missing = await assertPublicHttpUrl('https://missing.example/a', async () => {
      throw new Error('nxdomain')
    })
    assert.equal(missing.message, 'That link could not be resolved.')
  })
})

describe('quality and filenames', () => {
  it('accepts only the four qualities', () => {
    assert.equal(normalizeQuality(undefined), 'max')
    assert.equal(normalizeQuality('1080'), '1080')
    assert.equal(normalizeQuality('720'), '720')
    assert.equal(normalizeQuality('audio'), 'audio')
    assert.equal(normalizeQuality('4k'), null)
  })

  it('strips paths and control characters from filenames', () => {
    assert.equal(sanitizeFilename('../etc/passwd'), 'etc passwd')
    assert.equal(sanitizeFilename('  my: "film".mp4  '), 'my film')
    assert.equal(sanitizeFilename('CON'), '')
    assert.equal(sanitizeFilename(''), '')
    assert.equal(sanitizeFilename('a'.repeat(200)).length, 80)
    assert.equal(sanitizeFilename('冬季 光.mp4'), '冬季 光')
    assert.match(contentDisposition('冬季 光.mp4'), /filename\*=UTF-8''%E5%86%AC%E5%AD%A3%20%E5%85%89\.mp4/)
    assert.match(contentDisposition('Winter light.mp4'), /^attachment; filename="Winter light\.mp4"/)
    assert.equal(sectionSpec('', '').spec, '')
    assert.equal(sectionSpec('1:30', '2:00').spec, '*90-120')
    assert.equal(sectionSpec('1:02:00', '').spec, '*3720-inf')
    assert.match(sectionSpec('2:00', '1:00').message, /after the start/)
  })
})

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ytdlpAsset } from './tools.js'

describe('ytdlpAsset', () => {
  it('picks the official binary for each system', () => {
    assert.equal(ytdlpAsset('linux', 'x64'), 'yt-dlp_linux')
    assert.equal(ytdlpAsset('linux', 'arm64'), 'yt-dlp_linux_aarch64')
    assert.equal(ytdlpAsset('darwin', 'arm64'), 'yt-dlp_macos')
    assert.equal(ytdlpAsset('win32', 'x64'), 'yt-dlp.exe')
    assert.equal(ytdlpAsset('freebsd', 'x64'), null)
  })
})
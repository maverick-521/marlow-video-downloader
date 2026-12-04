import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'

const exec = promisify(execFile)

export function ytdlpAsset(platform, arch) {
  if (platform === 'win32') return 'yt-dlp.exe'
  if (platform === 'darwin') return 'yt-dlp_macos'
  if (platform === 'linux') return arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux'
  return null
}

async function version(bin, kind) {
  try {
    const flag = kind === 'ffmpeg' ? '-version' : '--version'
    const { stdout, stderr } = await exec(bin, [flag], { timeout: 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
    const text = `${stdout}\n${stderr}`
    if (kind === 'ffmpeg') return /ffmpeg version (\S+)/i.exec(text)?.[1] ?? null
    const line = text.trim().split(/\n/).map((entry) => entry.trim()).find(Boolean)
    return line && line.length < 40 ? line : null
  } catch {
    return null
  }
}

async function which(command) {
  try {
    const finder = process.platform === 'win32' ? 'where' : 'which'
    const { stdout } = await exec(finder, [command], { timeout: 8000, windowsHide: true })
    return stdout.split(/\n/).map((line) => line.trim()).find(Boolean) ?? null
  } catch {
    return null
  }
}

export async function ensureTools(tools, binDir) {
  tools.status = 'checking'
  const ytdlp = (await which('yt-dlp')) || path.join(binDir, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
  if (await version(ytdlp, 'ytdlp')) tools.ytdlp = ytdlp
  if (!tools.ytdlp) {
    tools.status = 'fetching yt-dlp'
    const asset = ytdlpAsset(process.platform, process.arch)
    if (!asset) throw new Error('No yt-dlp build for this system.')
    await fs.mkdir(binDir, { recursive: true })
    const dest = path.join(binDir, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
    const response = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, {
      redirect: 'follow',
      headers: { 'user-agent': 'Marlow/1.0' },
    })
    if (!response.ok) throw new Error(`Could not download yt-dlp (${response.status}).`)
    await fs.writeFile(dest, Buffer.from(await response.arrayBuffer()))
    if (process.platform !== 'win32') await fs.chmod(dest, 0o755)
    if (!(await version(dest, 'ytdlp'))) throw new Error('The downloaded yt-dlp binary did not start.')
    tools.ytdlp = dest
  }

  const ffmpeg = await which('ffmpeg')
  if (ffmpeg && (await version(ffmpeg, 'ffmpeg'))) {
    tools.ffmpeg = ffmpeg
    tools.ffmpegLocation = path.dirname(ffmpeg)
  } else {
    tools.status = 'fetching ffmpeg'
    await installFfmpeg(tools, binDir)
  }
  tools.status = 'updating yt-dlp'
  await updateYtDlp(tools.ytdlp)
  tools.status = 'ready'
}

async function updateYtDlp(bin) {
  if (!bin) return
  try {
    await exec(bin, ['-U'], { timeout: 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
  } catch {
    /* keep the copy we already have */
  }
}

async function installFfmpeg(tools, binDir) {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  let url
  let kind
  if (process.platform === 'linux') {
    url = `https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux${arch === 'arm64' ? 'arm64' : '64'}-gpl.tar.xz`
    kind = 'tar.xz'
  } else if (process.platform === 'win32') {
    url = `https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win${arch === 'arm64' ? 'arm64' : '64'}-gpl.zip`
    kind = 'zip'
  } else if (process.platform === 'darwin') {
    url = 'https://evermeet.cx/ffmpeg/getrelease/zip'
    kind = 'zip'
  } else {
    throw new Error('No ffmpeg build for this system.')
  }
  await fs.mkdir(binDir, { recursive: true })
  const archive = path.join(binDir, `ffmpeg.${kind === 'zip' ? 'zip' : 'tar.xz'}`)
  const response = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'Marlow/1.0' } })
  if (!response.ok) throw new Error(`Could not download ffmpeg (${response.status}).`)
  await fs.writeFile(archive, Buffer.from(await response.arrayBuffer()))
  const extracted = path.join(binDir, 'ffmpeg-src')
  await fs.rm(extracted, { recursive: true, force: true })
  await fs.mkdir(extracted, { recursive: true })
  await extract(archive, extracted, kind)
  const binary = await findBinary(extracted, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
  if (!binary) throw new Error('The ffmpeg archive did not contain ffmpeg.')
  const dest = path.join(binDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
  await fs.copyFile(binary, dest)
  if (process.platform !== 'win32') await fs.chmod(dest, 0o755)
  const probe = await findBinary(extracted, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
  if (probe) {
    const probeDest = path.join(binDir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
    await fs.copyFile(probe, probeDest)
    if (process.platform !== 'win32') await fs.chmod(probeDest, 0o755)
  }
  tools.ffmpeg = dest
  tools.ffmpegLocation = binDir
}

function extract(archive, dest, kind) {
  const args = kind === 'zip' ? ['-xf', archive, '-C', dest] : ['-xJf', archive, '-C', dest]
  return new Promise((resolve, reject) => {
    const child = spawn('tar', args, { windowsHide: true })
    child.on('error', () => reject(new Error('Could not unpack ffmpeg.')))
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Could not unpack ffmpeg.'))))
  })
}

async function findBinary(root, name) {
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.name.toLowerCase() === name.toLowerCase()) return full
    }
  }
  return null
}

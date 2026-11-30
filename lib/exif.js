// lib/exif.js

import fs from 'fs'
import path from 'path'
import { tmpdir } from 'os'
import crypto from 'crypto'
import ff from 'fluent-ffmpeg'
import sharp from 'sharp'
import { fileTypeFromBuffer } from 'file-type'
import { config } from '../settings.js'

// Matikan libvips cache agar RSS tidak membengkak
sharp.cache(false)

const MAX_SIZE = 1024 * 1024 // 1 MB
const MAX_DURATION = 10
const QUALITY = 80
const MIN_FPS = 15
const MAX_FPS = 30

const TMP = (ext) => path.join(tmpdir(), `${crypto.randomBytes(6).toString('hex')}.${ext}`)

const LADDER = [
  { scale: 512, fps: 30, dur: 10 },
  { scale: 512, fps: 25, dur: 10 },
  { scale: 512, fps: 20, dur: 8 },
  { scale: 384, fps: 20, dur: 8 },
  { scale: 320, fps: 18, dur: 6 },
  { scale: 256, fps: 15, dur: 5 }
]

function runFF(inputPath, outputPath, outputOptions, format) {
  return new Promise((resolve, reject) => {
    let stderrLog = ''
    ff(inputPath)
      .on('stderr', (line) => { stderrLog += line + '\n' })
      .on('error', (err) => reject(new Error(`FFmpeg error: ${err.message}\n${stderrLog}`)))
      .on('end', resolve)
      .addOutputOptions(outputOptions)
      .toFormat(format)
      .save(outputPath)
  })
}

function probeVideo(file) {
  return new Promise((resolve) => {
    ff.ffprobe(file, (err, data) => {
      if (err) return resolve({ fps: 30, duration: 0 })
      const stream = data.streams?.find((s) => s.codec_type === 'video')
      if (!stream) return resolve({ fps: 30, duration: 0 })
      const [a, b] = (stream.avg_frame_rate || '30/1').split('/').map(Number)
      const fps = (!b || isNaN(a / b)) ? 30 : Math.round(a / b)
      const duration = parseFloat(data.format?.duration || 0)
      resolve({ fps, duration })
    })
  })
}

export async function imageToWebp(media) {
  // Gunakan sharp terlebih dahulu (cepat & tidak perlu sistem FFmpeg terinstall)
  try {
    return await sharp(media)
      .resize(512, 512, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      })
      .webp({ quality: QUALITY })
      .toBuffer()
  } catch {
    // Fallback ke FFmpeg jika gambar corrupt atau format tertentu
    const tmpIn = TMP('png')
    const tmpOut = TMP('webp')
    fs.writeFileSync(tmpIn, media)

    const vf = `scale=w='min(512,iw)':h='min(512,ih)':force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000`

    try {
      await runFF(tmpIn, tmpOut, [
        '-vcodec', 'libwebp',
        '-vf', vf,
        '-quality', String(QUALITY),
        '-pix_fmt', 'yuva420p'
      ], 'webp')
      return fs.readFileSync(tmpOut)
    } finally {
      if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn)
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut)
    }
  }
}

export async function gifToWebp(media) {
  try {
    return await sharp(media, { animated: true })
      .resize(512, 512, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      })
      .webp({ quality: QUALITY })
      .toBuffer()
  } catch {
    return await videoToWebp(media)
  }
}

export async function videoToWebp(media) {
  const detected = await fileTypeFromBuffer(media)
  const ext = (detected?.ext === 'webm') ? 'webm' : 'mp4'
  const tmpIn = TMP(ext)
  fs.writeFileSync(tmpIn, media)

  try {
    const { fps: srcFps, duration } = await probeVideo(tmpIn)

    let resultBuff = null
    let lastError = null

    for (const { scale, fps, dur } of LADDER) {
      const targetFps = Math.max(MIN_FPS, Math.min(fps, srcFps, MAX_FPS))
      const targetDur = Math.min(dur, Math.floor(duration), MAX_DURATION)
      const outPath = TMP('webp')

      const vf = `fps=${targetFps},scale=w='min(${scale},iw)':h='min(${scale},ih)':force_original_aspect_ratio=decrease,pad=${scale}:${scale}:(ow-iw)/2:(oh-ih)/2:color=#00000000`

      try {
        await runFF(tmpIn, outPath, [
          '-vcodec', 'libwebp_anim',
          '-vf', vf,
          '-loop', '0',
          '-ss', '0',
          '-t', String(targetDur),
          '-an',
          '-preset', 'default',
          '-quality', String(QUALITY),
          '-compression_level', '6',
          '-pix_fmt', 'yuva420p'
        ], 'webp')
      } catch (err) {
        lastError = err
        if (fs.existsSync(outPath)) fs.unlinkSync(outPath)
        continue
      }

      const size = fs.statSync(outPath).size
      if (size <= MAX_SIZE) {
        resultBuff = fs.readFileSync(outPath)
        fs.unlinkSync(outPath)
        break
      }
      fs.unlinkSync(outPath)
    }

    if (!resultBuff) {
      if (lastError) throw lastError
      throw new Error('Gagal kompres video ke bawah batas 1MB untuk stiker WhatsApp.')
    }
    return resultBuff
  } finally {
    if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn)
  }
}

export async function extractStillFrame(webpBuffer) {
  return sharp(webpBuffer, { animated: false }).webp().toBuffer()
}

export async function writeExif(webpBuffer, metadata = {}) {
  const packname = metadata.packname || config.sticker?.packname || ''
  const author = metadata.author || config.sticker?.author || ''
  const categories = metadata.categories || ['✨']

  const json = {
    'sticker-pack-id': crypto.randomBytes(16).toString('hex'),
    'sticker-pack-name': packname,
    'sticker-pack-publisher': author,
    'emojis': categories
  }

  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ])
  const jsonBuff = Buffer.from(JSON.stringify(json), 'utf-8')
  const exif = Buffer.concat([exifAttr, jsonBuff])
  exif.writeUIntLE(jsonBuff.length, 14, 4)

  const exifChunkHeader = Buffer.from('EXIF')
  const exifChunkSize = Buffer.alloc(4)
  exifChunkSize.writeUInt32LE(exif.length, 0)
  const exifChunk = Buffer.concat([
    exifChunkHeader,
    exifChunkSize,
    exif,
    exif.length % 2 !== 0 ? Buffer.from([0x00]) : Buffer.alloc(0)
  ])

  if (webpBuffer.subarray(0, 4).toString() !== 'RIFF' || webpBuffer.subarray(8, 12).toString() !== 'WEBP') {
    return webpBuffer
  }

  let offset = 12
  const chunks = []
  let hasVp8x = false

  while (offset + 8 <= webpBuffer.length) {
    const tag = webpBuffer.toString('ascii', offset, offset + 4)
    const size = webpBuffer.readUInt32LE(offset + 4)
    const paddedSize = size + (size % 2)
    const chunkData = webpBuffer.subarray(offset, offset + 8 + paddedSize)

    if (tag === 'VP8X') {
      hasVp8x = true
      const modifiedVp8x = Buffer.from(chunkData)
      modifiedVp8x[8] |= 0x08 // Set bit ke-3 untuk menandakan ada EXIF
      chunks.push(modifiedVp8x)
    } else if (tag === 'EXIF') {
      // Hapus EXIF lama
    } else {
      chunks.push(chunkData)
    }

    offset += 8 + paddedSize
  }

  if (!hasVp8x) {
    try {
      const meta = await sharp(webpBuffer).metadata()
      const w = Math.max(0, (meta.width || 512) - 1)
      const h = Math.max(0, (meta.height || 512) - 1)
      const vp8xData = Buffer.alloc(10)
      vp8xData[0] = 0x08 // EXIF flag

      vp8xData.writeUIntLE(w, 4, 3)
      vp8xData.writeUIntLE(h, 7, 3)

      const newVp8x = Buffer.concat([
        Buffer.from('VP8X'),
        Buffer.from([0x0A, 0x00, 0x00, 0x00]),
        vp8xData
      ])
      chunks.unshift(newVp8x)
    } catch {
      // Lewati jika metadata tidak terbaca
    }
  }

  chunks.push(exifChunk)
  const body = Buffer.concat(chunks)
  const header = Buffer.alloc(12)
  header.write('RIFF', 0)
  header.writeUInt32LE(body.length + 4, 4)
  header.write('WEBP', 8)

  return Buffer.concat([header, body])
}

export async function convertToSticker(buffer, metadata = {}) {
  const detected = await fileTypeFromBuffer(buffer)
  const isWebp = detected ? /webp/.test(detected.mime) : false

  let webpBuffer
  let isAnimated = false

  if (isWebp) {
    webpBuffer = buffer
    isAnimated = buffer.includes(Buffer.from('ANIM'))
  } else if (detected && /jpeg|jpg|png/.test(detected.mime)) {
    webpBuffer = await imageToWebp(buffer)
    isAnimated = false
  } else if (detected && /gif/.test(detected.mime)) {
    webpBuffer = await gifToWebp(buffer)
    isAnimated = true
  } else if (detected && /video/.test(detected.mime)) {
    webpBuffer = await videoToWebp(buffer)
    isAnimated = true
  } else {
    webpBuffer = await imageToWebp(buffer)
    isAnimated = false
  }

  const finalSticker = await writeExif(webpBuffer, metadata).catch(() => webpBuffer)

  return {
    buffer: finalSticker,
    isAnimated
  }
}


// plugins/maker/stc.js
// Sound sticker WhatsApp. Format kawat aslinya: Message.134 (FutureProof)
// -> field 1 = Message -> field 26 = StickerMessage + audioMessage (field 26).
// Ref: WhiskeySockets/Baileys#2932. Diadaptasi ke zapo-js.

import { proto, getContentType, unwrapMessage } from 'zapo-js'
import { randomBytes } from 'node:crypto'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import sharp from 'sharp'
import { writeExif } from '../../lib/exif.js'

const FFMPEG_BIN = process.env.FFMPEG_PATH || ffmpegInstaller?.path || 'ffmpeg'

const STICKER_RAW_FIELD = '__stickerAudioFields'
const SOUND_STICKER_FIELD = 134
const SOUND_STICKER_PAYLOAD = '__soundStickerPayload'
const MAX_STICKER_BYTES = 500 * 1024

// Sesi "reply visual, lalu kirim audio": visual disimpan sebentar, kuncinya id
// pesan prompt bot (atau id pesan visual yang dimention user).
const PENDING_TTL_MS = 5 * 60 * 1000
const PENDING_MAX = 50
const pendingVisuals = new Map()

const varint = (n) => {
  const out = []
  let v = n
  while (v > 127) {
    out.push((v % 128) | 128)
    v = Math.floor(v / 128)
  }
  out.push(v)
  return Buffer.from(out)
}

const ld = (field, body) =>
  Buffer.concat([varint(field * 8 + 2), varint(body.length), body])

const mediaDomainInfo = (key) =>
  ld(74, Buffer.concat([Buffer.from([0x08, 0x01]), ld(2, key)]))

// Salinan parseWebpAnimation dari zapo-js (fungsi ini nggak diekspor lewat
// package exports). Dipakai buat dapet offset frame pertama di WebP animasi.
function parseAnimatedWebp(data) {
  const RIFF_HEADER_SIZE = 12
  const CHUNK_HEADER_SIZE = 8
  if (!data || data.length < RIFF_HEADER_SIZE + CHUNK_HEADER_SIZE) return null
  let offset = RIFF_HEADER_SIZE
  if (data.toString('ascii', offset, offset + 4) !== 'VP8X') return null
  offset += CHUNK_HEADER_SIZE + 10
  while (offset + CHUNK_HEADER_SIZE <= data.length) {
    const isAnmf = data.toString('ascii', offset, offset + 4) === 'ANMF'
    const sizeOffset = offset + 4
    if (sizeOffset + 4 > data.length) return null
    let chunkSize = (data[sizeOffset] |
      (data[sizeOffset + 1] << 8) |
      (data[sizeOffset + 2] << 16) |
      (data[sizeOffset + 3] << 24)) >>> 0
    if (chunkSize % 2 !== 0) chunkSize += 1
    const next = offset + CHUNK_HEADER_SIZE + chunkSize
    if (next <= offset || next > data.length) return null
    if (isAnmf) return { isAnimated: true, firstFrameLength: next }
    offset = next
  }
  return null
}

async function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input
  if (input instanceof Uint8Array) return Buffer.from(input)
  if (typeof input !== 'string') throw new Error('Sumber stiker tidak dikenali.')
  if (/^https?:\/\//i.test(input)) {
    const res = await fetch(input, { signal: AbortSignal.timeout(30000) })
    if (!res.ok) throw new Error(`Gagal unduh stiker: HTTP ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
  }
  return readFile(input)
}

// Media WA (mp4) butuh input seekable; kalau dikasih lewat stdin ffmpeg bisa
// gagal baca moov atom. Jadi buffer ditulis ke file temp dulu, lalu dihapus.
async function withTempInput(input, fn) {
  const file = join(tmpdir(), `arasbot-stc-${randomBytes(8).toString('hex')}`)
  await writeFile(file, input)
  try {
    return await fn(file)
  } finally {
    await unlink(file).catch(() => {})
  }
}

const runFFmpegRaw = (args) => new Promise((resolve, reject) => {
  const proc = spawn(FFMPEG_BIN, args)
  const chunks = []
  let stderr = ''
  proc.stdout.on('data', (chunk) => chunks.push(chunk))
  proc.stderr.on('data', (chunk) => { stderr += chunk.toString() })
  proc.on('error', () => reject(new Error('ffmpeg tidak ditemukan. Pasang ffmpeg atau pakai voice note OGG/Opus.')))
  proc.on('close', (code) => {
    if (code !== 0) return reject(new Error(stderr.slice(-500) || `ffmpeg keluar dengan kode ${code}`))
    resolve(Buffer.concat(chunks))
  })
})

const runFFmpeg = (args, input) =>
  withTempInput(input, (file) =>
    runFFmpegRaw(args.map((arg) => arg === '@INPUT@' ? file : arg)))

const isOpusOgg = (buf) =>
  buf.subarray(0, 4).toString('ascii') === 'OggS' &&
  buf.subarray(0, 256).includes(Buffer.from('OpusHead'))

async function toOpus(input) {
  const buf = await runFFmpeg([
    '-v', 'error',
    '-i', '@INPUT@',
    '-vn',
    '-map', '0:a:0',
    '-map_metadata', '-1',
    '-c:a', 'libopus',
    '-b:a', '64k',
    '-ar', '48000',
    '-ac', '1',
    '-f', 'ogg',
    'pipe:1'
  ], input)
  return { buf, mimetype: 'audio/ogg; codecs=opus' }
}

// Video yang di-reply dijadikan stiker animasi (WebP 512x512, transparan).
// WA membatasi stiker animasi ~500 KB, jadi coba beberapa level kompresi.
const WEBP_LADDER = [
  { dur: 5, fps: 12, quality: 70 },
  { dur: 5, fps: 10, quality: 55 },
  { dur: 4, fps: 10, quality: 45 },
  { dur: 3, fps: 8, quality: 40 }
]

async function toAnimatedWebp(input) {
  let last
  for (const { dur, fps, quality } of WEBP_LADDER) {
    const buf = await runFFmpeg([
      '-v', 'error',
      '-i', '@INPUT@',
      '-an',
      '-t', String(dur),
      '-vf', [
        `fps=${fps}`,
        'scale=512:512:force_original_aspect_ratio=decrease',
        'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
        'format=yuva420p'
      ].join(','),
      '-c:v', 'libwebp',
      '-loop', '0',
      '-quality', String(quality),
      '-f', 'webp',
      'pipe:1'
    ], input)
    const anim = parseAnimatedWebp(buf)
    if (!anim) throw new Error('Hasil konversi video bukan WebP animasi.')
    last = { buf, firstFrameLength: anim.firstFrameLength }
    if (buf.length <= MAX_STICKER_BYTES) return last
  }
  return last
}

async function toFirstFrame(input) {
  const png = await runFFmpeg([
    '-v', 'error',
    '-i', '@INPUT@',
    '-an',
    '-frames:v', '1',
    '-f', 'image2pipe',
    '-vcodec', 'png',
    'pipe:1'
  ], input)
  return buildStaticWebp(png)
}

function buildStaticWebp(input) {
  return sharp(input)
    .resize(512, 512, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .webp({ quality: 90 })
    .toBuffer()
}

// Visual dari image/sticker. Stiker WebP animasi dipakai apa adanya; selain
// itu di-flatten jadi WebP 512x512 statis.
async function prepareVisual(rawMedia, kind) {
  if (kind === 'sticker') {
    const anim = parseAnimatedWebp(rawMedia)
    if (anim) {
      return { buf: rawMedia, animated: true, firstFrameLength: anim.firstFrameLength }
    }
  }
  return { buf: await buildStaticWebp(rawMedia), animated: false, firstFrameLength: undefined }
}

async function uploadMedia(client, plain, type, mimetype, extra = {}) {
  const up = await client.message.upload(plain, {
    type,
    mimetype,
    ...(type === 'audio' ? { sidecar: false } : {}),
    ...extra
  })

  return {
    url: up.url || `https://mmg.whatsapp.net${up.directPath}`,
    directPath: up.directPath,
    mediaKey: Buffer.from(up.mediaKey),
    fileSha256: Buffer.from(up.fileSha256),
    fileEncSha256: Buffer.from(up.fileEncSha256),
    fileLength: up.fileLength,
    mediaKeyTimestamp: up.mediaKeyTimestamp,
    firstFrameLength: up.firstFrameLength,
    firstFrameSidecar: up.firstFrameSidecar
      ? Buffer.from(up.firstFrameSidecar)
      : undefined
  }
}

const DEFAULT_STICKER = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#1f2937"/><stop offset="1" stop-color="#7c3aed"/>
  </linearGradient></defs>
  <rect width="512" height="512" rx="96" fill="url(#g)"/>
  <text x="256" y="290" text-anchor="middle" font-family="sans-serif" font-size="92" font-weight="bold" fill="#ffffff">AUDIO</text>
</svg>`)

// Patch proto.Message.encode pakai queue supaya kirim sound sticker tidak
// saling menimpa kalau ada dua proses bareng.
let soundStickerQueue = Promise.resolve()
function enqueueSoundSticker(task) {
  const run = soundStickerQueue.then(task, task)
  soundStickerQueue = run.catch(() => {})
  return run
}

async function sendSoundSticker(client, chat, visual, audio) {
  // Tanpa EXIF pack metadata, WA nggak bisa baca info stiker dan cuma
  // nampilin frame pertama (stiker statis).
  const stickerBuf = await writeExif(visual.buf).catch(() => visual.buf)

  const [audioUp, stickerUp] = await Promise.all([
    uploadMedia(client, audio.buf, 'audio', audio.mimetype),
    uploadMedia(client, stickerBuf, 'sticker', 'image/webp',
      visual.animated ? { firstFrameLength: visual.firstFrameLength } : {})
  ])

  const audioBytes = Buffer.concat([
    Buffer.from(proto.Message.AudioMessage.encode({
      url: audioUp.url,
      mimetype: audio.mimetype,
      fileSha256: audioUp.fileSha256,
      fileEncSha256: audioUp.fileEncSha256,
      fileLength: audioUp.fileLength,
      mediaKey: audioUp.mediaKey,
      directPath: audioUp.directPath,
      mediaKeyTimestamp: audioUp.mediaKeyTimestamp
    }).finish()),
    ld(17, mediaDomainInfo(audioUp.mediaKey))
  ])

  // WAProto zapo belum punya field StickerMessage.audioMessage (26), jadi
  // disuntik manual ke encode StickerMessage (field 24 = 0 juga ada di
  // sound sticker kiriman WA asli).
  const stickerExtras = [
    [17, Buffer.concat([
      mediaDomainInfo(stickerUp.mediaKey),
      ld(82, varint(13001))
    ])]
  ]

  const stickerProto = {
    url: stickerUp.url,
    fileSha256: stickerUp.fileSha256,
    fileEncSha256: stickerUp.fileEncSha256,
    mediaKey: stickerUp.mediaKey,
    mimetype: 'image/webp',
    width: 512,
    height: 512,
    directPath: stickerUp.directPath,
    fileLength: stickerUp.fileLength,
    mediaKeyTimestamp: stickerUp.mediaKeyTimestamp,
    isAnimated: Boolean(visual.animated),
    ...(visual.animated ? {
      firstFrameLength: stickerUp.firstFrameLength ?? visual.firstFrameLength,
      firstFrameSidecar: stickerUp.firstFrameSidecar
    } : {}),
    stickerSentTs: Date.now(),
    [STICKER_RAW_FIELD]: stickerExtras
  }

  const originalStickerEncode = proto.Message.StickerMessage.encode
  let stickerBytes
  try {
    proto.Message.StickerMessage.encode = function (msg, writer) {
      const out = originalStickerEncode.call(this, msg, writer)
      const extras = msg && msg[STICKER_RAW_FIELD]
      if (Array.isArray(extras)) {
        for (const [field, body] of extras) {
          out.uint32(field * 8 + 2).bytes(body)
        }
      }
      return out
    }
    stickerBytes = Buffer.concat([
      Buffer.from(proto.Message.StickerMessage.encode(stickerProto).finish()),
      varint(24 * 8), Buffer.from([0]), // field 24 = 0
      ld(26, audioBytes)               // StickerMessage.audioMessage
    ])
  } finally {
    proto.Message.StickerMessage.encode = originalStickerEncode
  }

  // Format kawat sound sticker WA: Message.134 -> field 1 = Message ->
  // field 26 = StickerMessage (sudah termasuk audio di dalamnya).
  const soundStickerWrapper = ld(1, ld(26, stickerBytes))

  const payload = {
    messageContextInfo: { messageSecret: randomBytes(32) },
    // stickerMessage sengaja tetap ada di objek supaya zapo menghitung
    // atribut stanza `mediatype="sticker"`. Saat encode akan dibuang dan
    // diganti wrapper 134.
    stickerMessage: stickerProto,
    [SOUND_STICKER_PAYLOAD]: soundStickerWrapper
  }

  return enqueueSoundSticker(async () => {
    const originalMessageEncode = proto.Message.encode
    proto.Message.encode = function (msg, writer) {
      const wrapper = msg && msg[SOUND_STICKER_PAYLOAD]
      if (!wrapper) return originalMessageEncode.call(this, msg, writer)
      const {
        [SOUND_STICKER_PAYLOAD]: _raw,
        stickerMessage: _sticker,
        ...rest
      } = msg
      const out = originalMessageEncode.call(this, rest, writer)
      out.uint32(SOUND_STICKER_FIELD * 8 + 2).bytes(wrapper)
      return out
    }

    try {
      return await client.message.send(chat, payload)
    } finally {
      proto.Message.encode = originalMessageEncode
    }
  })
}

// Sesi pending visual: user reply image/sticker, bot simpan visual dan balas
// prompt. Audio berikutnya yang meng-quote prompt dipakai sebagai audionya.
function prunePending() {
  const now = Date.now()
  for (const [id, entry] of pendingVisuals) {
    if (now - entry.ts > PENDING_TTL_MS) pendingVisuals.delete(id)
  }
}

function rememberPending(id, entry) {
  if (!id) return
  prunePending()
  entry.ts = Date.now()
  if (!pendingVisuals.has(id) && pendingVisuals.size >= PENDING_MAX) {
    const oldest = pendingVisuals.keys().next().value
    if (oldest) pendingVisuals.delete(oldest)
  }
  pendingVisuals.set(id, entry)
}

function takePending(id) {
  if (!id) return null
  prunePending()
  const entry = pendingVisuals.get(id)
  if (!entry) return null
  for (const [key, value] of pendingVisuals) {
    if (value === entry) pendingVisuals.delete(key)
  }
  return entry
}

async function savePendingVisual(m, source) {
  try {
    const rawMedia = Buffer.from(await source.download())
    if (!rawMedia.length) throw new Error('Gagal mengunduh visual.')

    const isSticker = source.type === 'stickerMessage' || /webp/i.test(source.mime || '')
    const visual = await prepareVisual(rawMedia, isSticker ? 'sticker' : 'image')

    const sent = await m.reply(
      '✅ Visual diterima. Balas pesan ini dengan voice note/audio buat bikin stiker audio ya! 🎧'
    )
    const promptId = sent?.id || sent?.key?.id || sent?.messageId || null
    if (!promptId) throw new Error('Gagal menyimpan sesi visual (id pesan tidak ada).')

    const entry = { visual, chat: m.chat, sender: m.sender }
    rememberPending(promptId, entry)

    // Biar user juga bisa balas pesan visual aslinya langsung dengan audio.
    const originalId = m.quoted?.id
    if (originalId && originalId !== promptId) rememberPending(originalId, entry)
  } catch (err) {
    return m.reply(`Ugh... gagal simpan visual: ${err?.message || err} 😣💢`)
  }
}

async function handlePendingAudio(client, event) {
  if (!pendingVisuals.size || !event?.message || event.key?.fromMe) return

  const realMessage = unwrapMessage(event.message) || event.message
  if (getContentType(realMessage) !== 'audioMessage') return

  const content = realMessage.audioMessage
  const stanzaId = content?.contextInfo?.stanzaId
  const pending = takePending(stanzaId)
  if (!pending) return

  const chat = pending.chat || event.key?.remoteJid
  try {
    const rawMedia = Buffer.from(await client.message.downloadBytes(event.message))
    if (!rawMedia.length) throw new Error('Gagal mengunduh audio.')

    const audio = isOpusOgg(rawMedia)
      ? { buf: rawMedia, mimetype: 'audio/ogg; codecs=opus' }
      : await toOpus(rawMedia)
    if (audio.buf.length < 200) throw new Error('Audio terlalu pendek.')

    await sendSoundSticker(client, chat, pending.visual, audio)
    await client.message.send(chat, {
      conversation: '✅ Stiker audio berhasil dibuat, baka! 😤✨'
    }).catch(() => {})
  } catch (err) {
    await client.message.send(chat, {
      conversation: `Ugh... gagal bikin stiker audio: ${err?.message || err} 😣💢`
    }).catch(() => {})
  }
}

let stcListenerInstalled = false
export function installStcListener(client) {
  if (stcListenerInstalled || typeof client?.on !== 'function') return
  stcListenerInstalled = true
  client.on('message', (event) => {
    void handlePendingAudio(client, event).catch(() => {})
  })
}

export default {
  command: 'stc',
  alias: ['stickeraudio', 'audiosticker', 'sa'],
  category: 'maker',
  description: 'Membuat stiker audio dari voice note/audio/video yang di-reply. Video jadi stiker animasi + audionya. Reply gambar/stiker lalu kirim audio juga bisa.',
  help: '[url/path_gambar] (reply audio/video dulu; atau reply gambar/stiker lalu kirim audio; URL/path hanya untuk audio)',
  typing: true,

  async execute(m, { client, args }) {
    const q = m.quoted
    const isAudio = q && (q.type === 'audioMessage' || /^audio\//i.test(q.mime || ''))
    const isVideo = q && (q.type === 'videoMessage' || /^video\//i.test(q.mime || ''))
    const quotedVisual = q && (
      q.type === 'imageMessage' ||
      q.type === 'stickerMessage' ||
      /^image\//i.test(q.mime || '')
    )
    const currentVisual = m.type === 'imageMessage' || m.type === 'stickerMessage'

    if (!isAudio && !isVideo && !quotedVisual && !currentVisual) {
      return m.reply(
        'Reply voice note/audio/video/gambar/stiker dulu ya, baka! 😤\n' +
        'Contoh: reply video lalu `.stc`, atau reply gambar/stiker lalu kirim audio.'
      )
    }

    if (quotedVisual || currentVisual) {
      return savePendingVisual(m, quotedVisual ? q : m)
    }

    await m.reply(isVideo
      ? '🎬🎧 Video dijadikan stiker animasi + audio... tunggu sebentar ya! ✨'
      : '🎧 Bikin stiker audio... tunggu sebentar ya! ✨')

    try {
      const rawMedia = Buffer.from(await q.download())
      if (!rawMedia.length) throw new Error('Gagal mengunduh media yang di-reply.')

      // Voice note WA sudah Ogg/Opus, langsung dipakai. Audio dari video (atau
      // format lain) diekstrak/dikonversi ke Opus; flag -vn membuang videonya.
      const audio = isAudio && isOpusOgg(rawMedia)
        ? { buf: rawMedia, mimetype: 'audio/ogg; codecs=opus' }
        : await toOpus(rawMedia)
      if (audio.buf.length < 200) throw new Error('Medianya tidak punya audio yang bisa dipakai.')

      // Kalau yang di-reply video, video itulah yang jadi stiker animasi
      // (bukan gambar default). Fallback: frame pertama, lalu gambar default.
      let visual
      if (isVideo) {
        try {
          const anim = await toAnimatedWebp(rawMedia)
          visual = { buf: anim.buf, animated: true, firstFrameLength: anim.firstFrameLength }
        } catch {
          try {
            visual = { buf: await toFirstFrame(rawMedia), animated: false, firstFrameLength: undefined }
          } catch {
            visual = { buf: await buildStaticWebp(DEFAULT_STICKER), animated: false, firstFrameLength: undefined }
          }
        }
      } else {
        const source = args.join(' ').trim()
        visual = {
          buf: await buildStaticWebp(source ? await toBuffer(source) : DEFAULT_STICKER),
          animated: false,
          firstFrameLength: undefined
        }
      }

      const result = await sendSoundSticker(client, m.chat, visual, audio)
      const id = result?.id || result?.key?.id || result?.messageId || null
      return m.reply(`✅ Stiker audio berhasil dibuat, baka! 😤✨${id ? `\n\`${id}\`` : ''}`)
    } catch (err) {
      return m.reply(`Ugh... Gagal bikin stiker audio: ${err?.message || err} 😣💢`)
    }
  }
}

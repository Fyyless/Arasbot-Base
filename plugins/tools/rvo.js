// plugins/tools/rvo.js
// .rvo — buka media view-once: reply pesan view-once, bot download lalu kirim ulang
// sebagai gambar/video biasa (tidak view-once lagi).

import {
  capture as captureViewOnce,
  find as findViewOnce,
  findRecent,
  cacheSize
} from '../../lib/viewOnceCache.js'

const MAX_MEDIA_BYTES = 16 * 1024 * 1024

// WA sering meng-strip stanzaId & media dari quoted view-once. Jadi simpan
// view-once yang baru diterima bot di memory, dipakai .rvo kalau quote kosong.
const recentViewOnce = new Map()
const lastUnavailable = new Map()
const RECENT_MAX = 30
const RECENT_TTL_MS = 60 * 60 * 1000

function rememberViewOnce(chatJid, key, message) {
  if (!chatJid || !message) return
  const list = recentViewOnce.get(chatJid) || []
  list.push({ key, message, ts: Date.now() })
  while (list.length > RECENT_MAX) list.shift()
  recentViewOnce.set(chatJid, list)
}

function recallViewOnce(chatJid, stanzaId) {
  if (!chatJid) return []
  const now = Date.now()
  const list = (recentViewOnce.get(chatJid) || []).filter((e) => now - e.ts < RECENT_TTL_MS)
  recentViewOnce.set(chatJid, list)
  const sorted = list.slice().reverse()
  // Kalau quote bawa stanzaId, utamakan pesan yang benar-benar direply.
  return stanzaId
    ? [...sorted.filter((e) => e.key?.id === stanzaId), ...sorted.filter((e) => e.key?.id !== stanzaId)]
    : sorted
}

let listenerInstalled = false
export function installViewOnceListener(client) {
  if (listenerInstalled || typeof client?.on !== 'function') return
  listenerInstalled = true
  client.on('message', (event) => {
    try {
      if (!event?.message || !isViewOnce(event.message)) return
      const chat = event.key?.remoteJid
      if (chat) rememberViewOnce(chat, event.key, event.message)
    } catch {}
  })
  client.on('message_unavailable', (event) => {
    try {
      if (event?.kind !== 'view_once') return
      // Event ini nggak punya field `message`, tapi tetep gua lewatkan ke capture
      // kalau suatu versi zapo menyertakan media di sini.
      captureViewOnce(client, event)
      const chat = event.key?.remoteJid
      if (chat) {
        lastUnavailable.set(chat, {
          id: event.key?.id,
          kind: event.kind,
          resendRequested: event.resendRequested,
          rawNode: event.rawNode || null,
          ts: Date.now()
        })
        rememberViewOnce(chat, event.key, event.message || null)
      }
    } catch {}
  })
}

const MEDIA_FIELDS = [
  'imageMessage',
  'videoMessage',
  'ptvMessage',
  'audioMessage',
  'documentMessage',
  'stickerMessage'
]

function buildMessageKey(msg, m, fromQuoted, q) {
  if (fromQuoted) {
    return {
      remoteJid: m.chat,
      id: q?.id,
      fromMe: false,
      participant: q?.sender || m.quoted?.sender || m.sender
    }
  }
  return {
    remoteJid: m.chat,
    id: m.id,
    fromMe: m.fromMe,
    participant: m.sender
  }
}

// Buka wrapper view-once / ephemeral (bisa bertingkat, tergantung versi WA).
function unwrap(message) {
  let msg = message
  for (let i = 0; i < 5 && msg; i++) {
    const next =
      msg.viewOnceMessageV2?.message?.viewOnceMessage?.message ||
      msg.viewOnceMessageV2?.message ||
      msg.viewOnceMessage?.message ||
      msg.ephemeralMessage?.message
    if (!next) break
    msg = next
  }
  return msg
}

function isViewOnce(message) {
  if (!message) return false
  if (message.viewOnceMessage || message.viewOnceMessageV2) return true
  const media = findMedia(unwrap(message))
  return Boolean(media && media.content?.viewOnce)
}

function findMedia(message) {
  if (!message) return null
  for (const field of MEDIA_FIELDS) {
    if (message[field]) return { field, content: message[field] }
  }
  return null
}

// zapo-js mengirim "placeholder view_once" kalau view-once sudah dibuka di device lain:
// isinya cuma field `viewOnce: true`, tanpa directPath/mediaKey -> mustahil didownload.
function isPlaceholder(media) {
  if (!media) return true
  const c = media.content || {}
  return !c.directPath || !c.mediaKey
}

// Ambil quotedMessage mentah (masih mengandung wrapper view-once).
// Handler sudah mengekspos contextInfo asli di m.quoted — pakai itu sebagai
// fallback kalau struktur m.raw.message berbeda (conversation, tombol, dll).
function getQuotedRaw(m) {
  const msg = m.raw?.message
  const ctx =
    msg?.extendedTextMessage?.contextInfo ||
    msg?.imageMessage?.contextInfo ||
    msg?.videoMessage?.contextInfo ||
    msg?.documentMessage?.contextInfo ||
    m.quoted?.contextInfo ||
    null
  return ctx?.quotedMessage || null
}

function sendContent({ mime, bytes, fileName, caption }) {
  const mimetype = String(mime || '').toLowerCase()

  if (mimetype === 'image/webp') {
    return { type: 'sticker', media: bytes }
  }
  if (mimetype.startsWith('image/')) {
    return { type: 'image', media: bytes, mimetype, caption }
  }
  if (mimetype.startsWith('video/')) {
    return { type: 'video', media: bytes, mimetype, caption }
  }
  if (mimetype.startsWith('audio/')) {
    return { type: 'audio', media: bytes, mimetype, ptt: true, caption }
  }
  return {
    type: 'document',
    media: bytes,
    mimetype: mimetype || 'application/octet-stream',
    fileName: fileName || 'viewonce',
    caption
  }
}

export default {
  command: 'rvo',
  alias: ['viewonce', 'bukaviewonce', 'reveal'],
  category: 'tools',
  description: `> Membuka media view-once (gambar/video) lalu mengirim ulang sebagai media biasa.

Catatan: WA versi terbaru mengirim view-once hanya ke device primary. Kalau bot sebagai device linked tidak menerima blob media, .rvo akan melaporkan hal tersebut.

Cara pakai: reply pesan view-once dengan \`.rvo\`, atau kirim \`.rvo\` sambil melampirkan media view-once.`,
  help: '(reply media view-once)',
  onlyOwner: true,

  async execute(m, { client }) {
    installViewOnceListener(client)

    // Sumber paling handal: byte media yang di-download saat pesan masuk
    // (lib/viewOnceCache.js), sebelum server sempat strip media-nya.
    let cachedViewOnce = null
    try {
      cachedViewOnce = await findViewOnce(client, m.raw) || findRecent(m.chat)
    } catch {}

    const debugMode = /^debug\b/i.test(
      m.text.slice(m.prefix.length + m.command.length).trim()
    )
    const quotedRaw = getQuotedRaw(m)
    const q = m.quoted
    const fromQuoted = isViewOnce(quotedRaw) || Boolean(q?.isMedia)
    const fromSelf = !fromQuoted && isViewOnce(m.raw?.message)

    // Fallback: view-once sering hilang dari quoted context. Ambil pesan asli
    // dari store bot (kalau tersedia) lalu coba download dari situ.
    let stored = null
    if (typeof m.getQuotedObj === 'function') {
      try { stored = await m.getQuotedObj() } catch {}
    }
    const storedMsg = stored?.message || null
    const storedMedia = findMedia(unwrap(storedMsg))

    // Diagnostik: `.rvo debug` (reply view-once) — hanya boolean & nama field, tanpa isi key.
    if (debugMode) {
      const shape = (msg) => {
        const inner = unwrap(msg)
        const md = findMedia(inner)
        return {
          wrapper: msg
            ? Object.keys(msg).filter((k) =>
                /viewOnce|ephemeral|deviceSent|documentWithCaption/.test(k))
            : [],
          innerKeys: inner ? Object.keys(inner) : [],
          mediaField: md?.field || null,
          mediaKeys: md?.content ? Object.keys(md.content) : [],
          mime: md?.content?.mimetype || null,
          viewOnce: Boolean(md?.content?.viewOnce),
          directPath: Boolean(md?.content?.directPath),
          mediaKey: Boolean(md?.content?.mediaKey),
          fileEncSha256: Boolean(md?.content?.fileEncSha256)
        }
      }
      const childShape = (c) => {
        if (!c || typeof c !== 'object') return { tag: typeof c }
        return {
          tag: c.tag || null,
          attrs: c.attrs || {},
          children: Array.isArray(c.content)
            ? c.content.map((x) => x?.tag || typeof x)
            : typeof c.content
        }
      }
      const nodeShape = (node) => {
        if (!node) return null
        const unavailable = Array.isArray(node.content)
          ? node.content.find((c) => c?.tag === 'unavailable')
          : null
        return {
          tag: node.tag || null,
          attrs: node.attrs || {},
          unavailableType: unavailable?.attrs?.type || null,
          unavailableSubtype: node.attrs?.subtype || null,
          children: Array.isArray(node.content)
            ? node.content.map(childShape)
            : typeof node.content
        }
      }
      const unav = lastUnavailable.get(m.chat)
      const unavailableInfo = unav
        ? {
            id: unav.id,
            kind: unav.kind,
            resendRequested: unav.resendRequested,
            rawNode: nodeShape(unav.rawNode),
            ageSec: Math.round((Date.now() - unav.ts) / 1000)
          }
        : null
      const rawNode =
        global.crmstore?.loadNode?.(q?.id, m.chat) ||
        m.raw?.rawNode ||
        m.raw?.raw?.rawNode ||
        null
      const debugObj = {
        fromQuoted,
        fromSelf,
        quoted: shape(quotedRaw),
        quotedSerialized: {
          isMedia: Boolean(q?.isMedia),
          mime: q?.mime || '',
          type: q?.type || '',
          id: q?.id || null,
          hasDownload: typeof q?.download === 'function'
        },
        stored: shape(storedMsg),
        self: shape(m.raw?.message),
        cacheCount: recallViewOnce(m.chat, q?.id).length,
        downloadedCount: cacheSize(),
        cachedViewOnce: Boolean(cachedViewOnce?.buf?.length),
        unavailableInfo,
        rawNode: nodeShape(rawNode)
      }
      let dump = JSON.stringify(debugObj, null, 2)
      if (dump.length > 3400) dump = JSON.stringify(debugObj)
      return m.reply('🔧 *RVO DEBUG*\n```' + dump + '```')
    }

    if (!fromQuoted && !fromSelf) {
      return m.reply(
        `🔓 *Buka View Once*\n\n` +
        `Reply pesan view-once (gambar/video) dengan \`.rvo\`, ` +
        `atau kirim \`.rvo\` sambil melampirkan media view-once.`
      )
    }

    // Pesan yang mau diambil medianya.
    const targetRaw = fromQuoted ? quotedRaw : m.raw?.message
    const inner = unwrap(targetRaw)
    const media = findMedia(inner)
    const mime = q?.mime || media?.content?.mimetype || ''

    // Placeholder dari WhatsApp = media sudah dibuka/dihapus atau tidak pernah difanout ke device ini.
    // Tetap coba semua fallback di bawah sebelum menyerah.

    // Urutkan sumber kandidat, yang paling handal dulu.
    const recalled = recallViewOnce(m.chat, q?.id)
    const candidates = []

    // 1. View-once yang baru diterima bot (paling segar, mediaKey utuh).
    for (const entry of recalled) {
      candidates.push({ msg: entry.message, key: entry.key })
    }
    // 2. Pesan asli dari crmstore.
    if (storedMsg) candidates.push({ msg: storedMsg, key: stored?.key || q?.key })
    // 3. Quote (sering ter-strip, tapi tetap dicoba).
    if (fromQuoted && quotedRaw) {
      candidates.push({ msg: quotedRaw, key: buildMessageKey(quotedRaw, m, fromQuoted, q) })
    }
    // 4. Pesan view-once yang dikirim bareng .rvo.
    if (!fromQuoted && m.raw?.message) {
      candidates.push({ msg: m.raw.message, key: m.key })
    }

    // Kalau semua kandidat masih placeholder, tunggu sebentar sampai
    // PLACEHOLDER_MESSAGE_RESEND selesai (zapo sudah di-patch di patch.js).
    if (!candidates.some((c) => !isPlaceholder(findMedia(unwrap(c.msg))))) {
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 500))
        const fresh = recallViewOnce(m.chat, q?.id)
          .filter((e) => e.message && !isPlaceholder(findMedia(unwrap(e.message))))
        if (fresh.length) {
          for (const entry of fresh) {
            candidates.unshift({ msg: entry.message, key: entry.key })
          }
          break
        }
      }
    }

    // Resend PLACEHOLDER_MESSAGE_RESEND bisa baru selesai setelah tunggu tadi.
    // Cek ulang cache byte media sebelum menyerah.
    if (!cachedViewOnce?.buf?.length) {
      try {
        cachedViewOnce = await findViewOnce(client, m.raw) || findRecent(m.chat)
      } catch {}
    }

    // Info media terbaik buat nama file & MIME saat kirim ulang.
    const bestMedia =
      candidates.map((c) => findMedia(unwrap(c.msg))).find((md) => md && !isPlaceholder(md)) ||
      media ||
      storedMedia
    const finalMime = mime || bestMedia?.content?.mimetype || cachedViewOnce?.mime || ''
    const finalFileName = bestMedia?.content?.fileName || 'viewonce'

    // --- Fase 0: cache byte media hasil download saat pesan masuk ---
    let bytes = cachedViewOnce?.buf?.length ? cachedViewOnce.buf : null
    let lastErr = null

    // --- Fase 1: download langsung ---
    for (const { msg } of candidates) {
      if (bytes?.length) break
      if (isPlaceholder(findMedia(unwrap(msg)))) {
        lastErr = lastErr || new Error('media memang tidak ada di sini (stripped view-once)')
        continue
      }
      try {
        bytes = await client.message.downloadBytes(msg)
        if (bytes?.length) break
      } catch (err) {
        lastErr = err
      }
    }

    // --- Fase 2: reupload — minta WhatsApp kirim ulang blob medianya ---
    if (!bytes) {
      for (const { msg, key } of candidates) {
        if (bytes) break
        const candMedia = findMedia(unwrap(msg))
        if (!candMedia || isPlaceholder(candMedia)) continue
        const candKey = key || buildMessageKey(msg, m, fromQuoted, q)
        if (!candKey?.id || !candKey?.remoteJid) continue
        try {
          const retry = await client.message.requestMediaReupload({ key: candKey, message: msg })
          if (retry?.result === 'success' && retry.directPath) {
            bytes = await client.message.downloadBytes({
              [candMedia.field]: { ...candMedia.content, directPath: retry.directPath }
            })
            if (bytes?.length) break
          }
          lastErr = lastErr || new Error('reupload tidak dapat media')
        } catch (retryErr) {
          lastErr = retryErr
        }
      }
    }

    // --- Fase 3: fallback lama via q.download() (Serialized → watcher) ---
    if (!bytes && fromQuoted && typeof q?.download === 'function') {
      try {
        bytes = await q.download()
      } catch (err) {
        lastErr = lastErr || err
      }
    }

    if (!bytes) {
      return m.reply(
        `❌ Media view-once ini tidak dikirim ke akun bot.\n\n` +
        `Stanza WhatsApp-nya cuma berisi \`<unavailable type="view_once">\` — ` +
        `tanpa \`<enc>\`, \`directPath\`, \`mediaKey\`, dan tanpa byte media. ` +
        `Bot ini adalah device linked/companion, sedangkan WA versi sekarang mengirim view-once hanya ke device primary (HP).\n\n` +
        `Resend sudah diminta tapi primary tidak mengirim ulang (pesan ini juga dari nomor primary/owner, ` +
        `dan WA melarang self-view). Jadi tidak ada yang bisa didownload dari sisi bot.\n\n` +
        `Detail: ${lastErr?.message || lastErr || 'tidak ada data media'}`
      )
    }

    if (!bytes.length) {
      return m.reply('❌ Media view-once kosong / tidak bisa diambil.')
    }
    if (bytes.length > MAX_MEDIA_BYTES) {
      return m.reply(`❌ Media terlalu besar (${(bytes.length / 1048576).toFixed(1)}MB, maks 16MB).`)
    }

    const sender = fromQuoted
      ? (q?.sender || m.quoted?.sender || null)
      : m.sender
    const caption = `🔓 *View Once dibuka*${sender ? `\n\nDari: @${String(sender).split('@')[0]}` : ''}`

    try {
      return await client.message.send(
        m.chat,
        sendContent({ mime: finalMime, bytes: Buffer.from(bytes), fileName: finalFileName, caption }),
        {
          quote: m.raw,
          mentions: sender ? [sender] : []
        }
      )
    } catch (err) {
      return m.reply(`❌ Berhasil diunduh, tapi gagal mengirim ulang: ${err?.message || err}`)
    }
  }
}

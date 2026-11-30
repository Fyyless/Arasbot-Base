// lib/captcha.js

import sharp from 'sharp'
import Database from 'better-sqlite3'
import { isGroupJid, isLidJid, toUserJid } from 'zapo-js'
import sPR, { sendSelectiveGroupMessage } from './sendPrivateRelay.js'
import { SESSION_DB_PATH } from './paths.js'

let sessionDb = null
process.once('exit', () => {
  try { sessionDb?.close() } catch {}
})
function getCompanionDeviceFromDb(userJid) {
  if (!userJid) return null
  try {
    if (!sessionDb) {
      sessionDb = new Database(SESSION_DB_PATH, { readonly: true, fileMustExist: true })
      sessionDb.pragma('cache_size = -1000')
      sessionDb.pragma('mmap_size = 0')
    }
    const cleanUser = String(userJid).split('@')[0].split(':')[0]
    const row = sessionDb
      .prepare('SELECT device FROM signal_session WHERE user = ? AND device > 0 ORDER BY device DESC LIMIT 1')
      .get(cleanUser)
    return row?.device ? Number(row.device) : null
  } catch {
    return null
  }
}

// Matikan cache libvips agar hemat memori RSS di panel Pterodactyl
sharp.cache(false)

// Karakter yang mudah dibaca manusia (tanpa 0/O, 1/I/l agar tidak membingungkan)
const CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

// Bounded LRU Cache untuk Whitelist Verifikasi (Mencegah Memory Leak)
class LRU extends Map {
  constructor(maxSize = 200) {
    super()
    this.maxSize = maxSize
  }
  get(key) {
    if (!super.has(key)) return undefined
    const val = super.get(key)
    super.delete(key)
    super.set(key, val)
    return val
  }
  set(key, val) {
    if (super.has(key)) super.delete(key)
    super.set(key, val)
    if (this.size > this.maxSize) {
      this.delete(this.keys().next().value)
    }
    return this
  }
}

// Quoted Newsletter Les Store (Fake Quoted)
export const packHandler = {
  key: {
    fromMe: false,
    participant: '0@s.whatsapp.net',
    remoteJid: '120363400662819774@g.us'
  },
  message: {
    newsletterAdminInviteMessage: {
      newsletterJid: '12345678@newsletter',
      newsletterName: 'Les Store',
      caption: 'Script Masih Project | Owner'
    }
  }
}

// Sesi Captcha Antibot aktif: key `${chat}:${sender}` -> { code, timeoutId, createdAt, attempts, chat, sender, deviceId }
export const activeCaptchas = new Map()

// Bersihkan sesi captcha kedaluwarsa setiap 1 menit (mencegah memory leak)
setInterval(() => {
  const now = Date.now()
  for (const [key, session] of activeCaptchas.entries()) {
    if (now - session.createdAt > 50000) {
      if (session.timeoutId) clearTimeout(session.timeoutId)
      activeCaptchas.delete(key)
    }
  }
}, 60000).unref()

// Whitelist sementara bagi user yang berhasil menyelesaikan captcha (5 menit)
export const solvedCaptchaWhitelist = new LRU(200)

/**
 * Cek apakah nomor baru saja menyelesaikan captcha dalam 5 menit terakhir
 */
export function isRecentlyVerified(chat, sender) {
  const last = solvedCaptchaWhitelist.get(`${chat}:${sender}`) || 0
  return Date.now() - last < 300000 // 5 menit
}

/**
 * Generate kode acak 8 karakter
 */
export function generateCaptchaCode(length = 8) {
  let result = ''
  for (let i = 0; i < length; i++) {
    result += CHARS.charAt(Math.floor(Math.random() * CHARS.length))
  }
  return result
}

/**
 * Membuat buffer gambar PNG Captcha banner-style otentik dengan distorsi gelombang anti-bot
 * Mendukung teks kustom (misal: "CENCORED" atau kode 8 karakter unik)
 * @param {string} code - Teks captcha (default 8 karakter acak)
 * @returns {Promise<Buffer>} Buffer PNG
 */
export async function generateCaptchaImage(code = generateCaptchaCode(8)) {
  const width = 760
  const height = 300

  // 1. Noise: 350+ bintik debu/specks halus
  let specks = ''
  for (let i = 0; i < 350; i++) {
    const cx = Math.floor(Math.random() * (width - 40)) + 20
    const cy = Math.floor(Math.random() * (height - 40)) + 20
    const r = (Math.random() * 1.5 + 0.5).toFixed(1)
    const op = (Math.random() * 0.4 + 0.15).toFixed(2)
    specks += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#64748b" opacity="${op}"/>`
  }

  // 2. Garis gelombang spline sinusoidal melengkung elegan memotong teks
  const wave1 = 'M 10 90 C 180 20, 360 210, 750 90'
  const wave2 = 'M 10 140 C 200 230, 480 40, 750 160'
  const wave3 = 'M 10 180 C 180 110, 520 250, 750 140'
  const wave4 = 'M 10 220 C 240 270, 460 130, 750 200'

  // 3. Karakter terdistorsi (Sine baseline displacement, Rotate, Skew, Stretch)
  const chars = String(code).split('')
  const total = chars.length
  const spacing = Math.floor((width - 130) / total)
  const startX = 65

  let charSvgs = ''
  chars.forEach((c, idx) => {
    const x = startX + idx * spacing
    const yOffset = Math.sin(idx * 1.3) * 22
    const y = 175 + yOffset

    const rot = (Math.sin(idx * 1.8) * 16).toFixed(1)
    const scaleY = (1 + Math.sin(idx * 1.2) * 0.12).toFixed(2)
    const skew = (Math.cos(idx * 1.4) * 14).toFixed(1)

    // Gradasi nuansa biru indigo/cobalt otentik seperti sampel CAPTCHA
    const inkColors = ['#2544a0', '#3b5998', '#344b92', '#2a3b8f', '#435ba1', '#1e3a8a']
    const fill = inkColors[idx % inkColors.length]

    charSvgs += `<text x="${x}" y="${y}" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="88" font-weight="900" fill="${fill}" text-anchor="middle" transform="rotate(${rot} ${x} ${y}) skewX(${skew}) scale(1 ${scaleY})">${c}</text>`
  })

  const svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <!-- Card Background (Rounded white card with subtle sleek border) -->
    <rect x="6" y="6" width="${width - 12}" height="${height - 12}" rx="28" fill="#ffffff" stroke="#cbd5e1" stroke-width="3.5"/>
    ${specks}
    <!-- Intersecting Wave Curves -->
    <path d="${wave1}" fill="none" stroke="#93c5fd" stroke-width="2.5" opacity="0.75"/>
    <path d="${wave2}" fill="none" stroke="#818cf8" stroke-width="2" opacity="0.7"/>
    <path d="${wave3}" fill="none" stroke="#a5b4fc" stroke-width="2.5" opacity="0.65"/>
    <path d="${wave4}" fill="none" stroke="#bfdbfe" stroke-width="2" opacity="0.6"/>
    <!-- Distorted Captcha Characters -->
    ${charSvgs}
  </svg>`

  return sharp(Buffer.from(svg)).png().toBuffer()
}

/**
 * Ekstraksi Device ID target / pengirim pesan (Zapo-js / Baileys compatible)
 * @param {any} msg
 * @param {number} fallback
 * @returns {number}
 */
export function extractDeviceId(msg, fallback = 0) {
  if (typeof msg === 'number') return msg
  if (typeof msg === 'string' && /^\d+$/.test(msg.trim())) return Number(msg.trim())

  // 1. Cek segmen :(\d+)@ langsung dari rawParticipant / participant
  const rawPart =
    msg?.rawParticipant ||
    msg?.key?.rawParticipant ||
    msg?.rawNode?.attrs?.participant ||
    msg?.raw?.rawNode?.attrs?.participant ||
    msg?.raw?.attrs?.participant ||
    msg?.contextInfo?.participant ||
    msg?.key?.participant ||
    msg?.raw?.key?.participant ||
    (typeof msg === 'string' ? msg : '')

  const match = String(rawPart).match(/:(\d+)@/)
  if (match) return Number(match[1])

  // 2. Cek properti senderDevice numerik jika > 0
  if (msg?.senderDevice !== undefined && msg?.senderDevice !== null) {
    const num = Number(msg.senderDevice)
    if (!Number.isNaN(num) && num > 0) return num
  }
  if (msg?.key?.senderDevice !== undefined && msg?.key?.senderDevice !== null) {
    const num = Number(msg.key.senderDevice)
    if (!Number.isNaN(num) && num > 0) return num
  }
  if (msg?.raw?.key?.senderDevice !== undefined && msg?.raw?.key?.senderDevice !== null) {
    const num = Number(msg.raw.key.senderDevice)
    if (!Number.isNaN(num) && num > 0) return num
  }

  // 3. Lookup ke crmstore jika pesan memiliki stanzaId/msgId
  const msgId = msg?.id || msg?.key?.id || msg?.contextInfo?.stanzaId || msg?.stanzaId
  const chatJid = msg?.chat || msg?.key?.remoteJid
  let foundInCrm = false
  if (msgId && global.crmstore?.loadNode) {
    try {
      const storedNode = global.crmstore.loadNode(msgId, chatJid) || global.crmstore.loadNode(msgId)
      const storedPart = storedNode?.attrs?.participant
      if (storedPart) {
        foundInCrm = true
        const storedMatch = String(storedPart).match(/:(\d+)@/)
        if (storedMatch) return Number(storedMatch[1])
        return 0 // Stanza asli tersimpan tanpa segmen device -> device 0 (primary)
      }
    } catch {}
  }

  // 4. Cek fallback signal_session untuk companion device aktif HANYA jika tidak ditemukan di crmstore
  if (!foundInCrm) {
    const senderJid = msg?.sender || msg?.key?.participant || msg?.participant || (typeof msg === 'string' ? msg : '')
    if (senderJid) {
      const companionDev = getCompanionDeviceFromDb(senderJid) || getCompanionDeviceFromDb(rawPart)
      if (companionDev) return companionDev
    }
  }

  // 5. Jika eksplisit bernilai 0
  if (msg?.senderDevice === 0 || msg?.key?.senderDevice === 0) {
    return 0
  }

  return Number(fallback)
}

/**
 * Memulai tantangan Captcha Verifikasi Antibot 45 Detik (Dual Selective Delivery)
 * - Target melihat: Gambar asli 8 karakter
 * - Anggota grup lain melihat: Gambar bertulisan "CENCORED"
 * - Disertai Device ID Target, sehingga hanya device tersebut yang bisa menjawab verifikasi
 *
 * @returns {Promise<boolean>} true jika tantangan berhasil dikirim
 */
export async function startCaptchaChallenge({
  client,
  chat,
  sender,
  mention,
  indicators,
  quote,
  deviceId
}) {
  const captchaKey = `${chat}:${sender}`

  // Jangan dobel challenge jika sudah aktif
  if (activeCaptchas.has(captchaKey)) {
    return false
  }

  // Batasi maksimal 100 sesi captcha aktif bersamaan (mencegah memory explosion)
  if (activeCaptchas.size >= 100) {
    const oldestKey = activeCaptchas.keys().next().value
    const oldest = activeCaptchas.get(oldestKey)
    if (oldest?.timeoutId) clearTimeout(oldest.timeoutId)
    activeCaptchas.delete(oldestKey)
  }

  // Ekstrak target Device ID (misal: :0@s.whatsapp.net -> 0, :2@s.whatsapp.net -> 2)
  const expectedDeviceId = extractDeviceId(
    deviceId !== undefined && deviceId !== null && Number(deviceId) > 0 ? deviceId : quote || deviceId || sender,
    0
  )

  // Generate 8 Karakter Captcha dan buat kedua gambar (Asli & CENCORED)
  const code = generateCaptchaCode(8)
  const [realImageBuffer, censoredImageBuffer] = await Promise.all([
    generateCaptchaImage(code).catch(() => null),
    generateCaptchaImage('CENCORED').catch(() => null)
  ])

  if (!realImageBuffer) return false

  const timeoutId = setTimeout(async () => {
    const session = activeCaptchas.get(captchaKey)
    if (session) {
      activeCaptchas.delete(captchaKey)
      await client.message.send(chat, {
        conversation: `Waktu 45 detik habis! ${mention || sender} (Device ${expectedDeviceId}) tidak menyelesaikan Verifikasi Antibot! Terbukti bot asing, sayonara~ 💢💨`
      }, {
        mentions: [sender],
        quote: packHandler
      }).catch(() => {})
      await client.group.removeParticipants(chat, [sender]).catch(() => {})
    }
  }, 45000)

  activeCaptchas.set(captchaKey, {
    code,
    timeoutId,
    createdAt: Date.now(),
    attempts: 0,
    chat,
    sender,
    deviceId: expectedDeviceId
  })

  const indicatorText = indicators ? `*Indikator:* ${indicators}\n` : ''
  const caption =
    `🛡️ *VERIFIKASI ANTIBOT (45 DETIK)*\n\n` +
    `Hei ${mention || sender}! Akun kamu terdeteksi mencurigakan oleh sistem keamanan! 🤖💢\n` +
    indicatorText +
    `Untuk membuktikan kamu *manusia asli*, ketik perintah berikut ke grup ini:\n` +
    `👉 .imnotbot (kode-8-karakter)\n` +
    `_Contoh: .imnotbot 8K9MP2AX_\n\n` +
    `⏳ *Batas Waktu:* 45 Detik\n` +
    `🎯 *Kesempatan:* Maksimal 3x Percobaan\n` +
    `💡 *Cara Jawab:* Ketik .imnotbot <code> (bisa reply gambar atau langsung ketik)\n` +
    `📱 *Device ID:* ${expectedDeviceId}\n\n` +
    `_Hmph! Hanya perangkat dengan Device ID di atas yang dapat mengirim verifikasi. Kalau dalam 45 detik tidak menjawab atau salah 3x, kamu langsung aku tendang! Baka! 😤💨_`

  const isGroup = isGroupJid(chat)

  if (isGroup && censoredImageBuffer) {
    // 1. Ekstrak target LID dan PN secara komprehensif dari sender, quote, contacts, dan crmdb
    let targetLid = null
    let targetPn = null

    if (isLidJid(sender)) {
      targetLid = toUserJid(sender)
    } else if (sender) {
      targetPn = toUserJid(sender)
    }

    const qKey = quote?.key || (quote?.remoteJid ? quote : null) || quote?.raw?.key
    const qRawNodeAttrs = quote?.rawNode?.attrs || quote?.raw?.rawNode?.attrs
    const candidateJids = [
      quote?.rawParticipant,
      quote?.raw?.rawParticipant,
      quote?.participant,
      qKey?.rawParticipant,
      qKey?.participant,
      qKey?.participantAlt,
      qRawNodeAttrs?.participant,
      qRawNodeAttrs?.participant_pn
    ].filter(Boolean)

    for (const cand of candidateJids) {
      const cleanCand = toUserJid(cand)
      if (isLidJid(cleanCand) && !targetLid) {
        targetLid = cleanCand
      } else if (!isLidJid(cleanCand) && !targetPn && cleanCand.includes('@')) {
        targetPn = cleanCand
      }
    }

    if (!targetLid && targetPn) {
      try {
        const { findContact } = await import('../db/contacts.js')
        const c = findContact(targetPn)
        if (c?.lid_jid) targetLid = toUserJid(c.lid_jid)
      } catch {}
    }

    if (!targetPn && targetLid) {
      try {
        const { findContact } = await import('../db/contacts.js')
        const c = findContact(targetLid)
        if (c?.pn_jid) targetPn = toUserJid(c.pn_jid)
      } catch {}
    }

    if (!targetLid && targetPn) {
      try {
        const { db: crmDb } = await import('./crmstore.js')
        const clean = targetPn.split('@')[0]
        const rows = crmDb.prepare("SELECT data FROM nodes WHERE (data LIKE ? AND data LIKE '%participant%') ORDER BY rowid DESC LIMIT 5").all(`%${clean}%`)
        for (const row of rows) {
          try {
            const parsed = JSON.parse(row.data)
            const cand = parsed.attrs?.participant
            if (cand && isLidJid(cand)) {
              targetLid = toUserJid(cand)
              break
            }
          } catch {}
        }
      } catch {}
    }

    // Simpan relasi yang ditemukan ke contacts.js agar permanen dan tersinkronisasi
    if (targetLid && targetPn) {
      try {
        const { saveOrUpdateContact } = await import('../db/contacts.js')
        saveOrUpdateContact({ lidJid: targetLid, pnJid: targetPn, pushName: quote?.pushName })
      } catch {}
    }

    const targetList = Array.from(new Set([targetPn, targetLid, sender].filter(Boolean)))

    // 2. Pesan A (Real Captcha): HANYA dikirim ke target (+ bot) dengan mode 'include'
    // Dikirim terlebih dahulu secara terpisah agar tidak bentrok atau balapan (race condition) dengan pesan B
    try {
      await sPR(
        client,
        chat,
        {
          type: 'image',
          media: realImageBuffer,
          mimetype: 'image/png',
          caption
        },
        {
          mode: 'include',
          target: targetList,
          targetMe: true,
          hideDecryptFail: true,
          quote: quote || packHandler,
          mentions: [sender]
        }
      )
    } catch (err) {
      console.error('[CAPTCHA] sPR real captcha ke grup gagal:', err?.message || err)
    }

    // Jeda kecil (400ms) agar socket flushing & proses sender key pesan A tuntas sebelum pesan B dikirim
    await new Promise((resolve) => setTimeout(resolve, 400))

    // 3. Pesan B (Censored Captcha): Dikirim ke SEMUA anggota grup lainnya dengan mode 'exclude'
    // Target di-exclude sehingga di layar target pesan bertulisan CENCORED ini tidak terkirim/terdekripsi
    try {
      await sPR(
        client,
        chat,
        {
          type: 'image',
          media: censoredImageBuffer,
          mimetype: 'image/png',
          caption
        },
        {
          mode: 'exclude',
          target: targetList,
          targetMe: false,
          hideDecryptFail: true,
          quote: quote || packHandler,
          mentions: [sender]
        }
      )
    } catch (err) {
      console.warn('[CAPTCHA] sPR exclude censored captcha gagal:', err?.message || err)
      // PENTING: JANGAN fallback kirim CENCORED normal ke grup!
      // Mengirim gambar censored normal ke grup akan membuat target melihat gambar CENCORED!
    }
  } else {
    // Jika di DM / private chat: kirim langsung gambar asli
    await client.message.send(chat, {
      type: 'image',
      media: realImageBuffer,
      mimetype: 'image/png',
      caption
    }, {
      mentions: [sender],
      quote: quote || packHandler
    }).catch(() => {})
  }

  return true
}

/**
 * Handler penangkap jawaban captcha di grup
 * Dilengkapi validasi Device ID: hanya device yang terkena antibot yang boleh memverifikasi
 * @returns {Promise<boolean>} true jika pesan adalah respon captcha yang diproses
 */
export async function handleCaptchaVerification(m, client, { deleteMessage, kickUser } = {}) {
  const rawText = String(m.text || m.body || '').trim()
  const imNotBotRegex = /^[.#!/\s]*imnotbot(?:\s+(.+))?$/i
  const isImNotBot = imNotBotRegex.test(rawText)

  // Jika bukan di grup, tangani perintah .imnotbot langsung di sini
  if (!m.isGroup) {
    if (isImNotBot) {
      await client.message.send(m.chat, {
        conversation: 'Hmph! Verifikasi antibot hanya berlaku di dalam grup, baka! 😤'
      }, { quote: packHandler }).catch(() => {})
      return true
    }
    return false
  }

  const captchaKey = `${m.chat}:${m.sender}`
  const pendingCaptcha = activeCaptchas.get(captchaKey)

  // Jika di grup tapi user tidak sedang memiliki sesi verifikasi aktif
  if (!pendingCaptcha) {
    if (isImNotBot) {
      const sender = m.sender
      const mention = sender ? `@${sender.split('@')[0]}` : 'kamu'
      await client.message.send(m.chat, {
        conversation: `Hmph! Kamu kan sedang tidak memiliki sesi Verifikasi AntiBot yang aktif di grup ini, ${mention}! 😤✨`
      }, {
        mentions: sender ? [sender] : [],
        quote: packHandler
      }).catch(() => {})
      return true
    }
    return false
  }

  const sender = m.sender
  const mention = `@${sender.split('@')[0]}`

  // Cek apakah pesan menggunakan format .imnotbot (code)
  const match = rawText.match(imNotBotRegex)

  // Jika pengirim mengirim pesan lain (tanpa .imnotbot) saat sedang ditantang captcha:
  // Diamkan saja: tidak perlu hapus pesan dan tidak perlu kirim respon/peringatan apapun
  if (!match) {
    return true
  }

  // 1. VALIDASI DEVICE ID: Cek apakah pengirim jawaban menggunakan Device ID yang sama
  const answerDeviceId = extractDeviceId(m, 0)

  if (
    pendingCaptcha.deviceId !== undefined &&
    pendingCaptcha.deviceId !== null &&
    Number(answerDeviceId) !== Number(pendingCaptcha.deviceId)
  ) {
    await client.message.send(m.chat, {
      conversation: `⚠️ *DEVICE ID MISMATCH!*\nHei ${mention}! Jawaban ditolak! Verifikasi hanya diizinkan dari Device ID terdaftar (${pendingCaptcha.deviceId}), sedangkan kamu menjawab dari Device ID ${answerDeviceId}! 💢`
    }, {
      mentions: [sender],
      quote: packHandler
    }).catch(() => {})
    return true
  }

  const rawArg = match[1] ? match[1].trim() : ''

  // Jika hanya ketik .imnotbot tanpa kode:
  if (!rawArg) {
    await client.message.send(m.chat, {
      conversation: `💡 *FORMAT BELUM LENGKAP!*\nHei ${mention}! Masukkan juga 8 karakter dari gambar!\n👉 Format: .imnotbot (kode)\nContoh: .imnotbot 8K9MP2AX dari Device ${pendingCaptcha.deviceId}! 💢`
    }, {
      mentions: [sender],
      quote: packHandler
    }).catch(() => {})
    return true
  }

  const cleanAnswer = rawArg.toUpperCase().replace(/\s+/g, '')

  // 2. KASUS A: JAWABAN BENAR (8 Karakter Cocok)
  if (cleanAnswer === pendingCaptcha.code) {
    clearTimeout(pendingCaptcha.timeoutId)
    activeCaptchas.delete(captchaKey)
    solvedCaptchaWhitelist.set(captchaKey, Date.now())

    await client.message.send(m.chat, {
      conversation: `Hmph! Kode 8 karakter benar! Ternyata kamu manusia beneran dari Device ${answerDeviceId}... ${mention}! 😤✨\nKali ini aku ampuni, jangan coba-coba aneh lagi ya, baka! 💢😳`
    }, {
      mentions: [sender],
      quote: packHandler
    }).catch(() => {})

    return true
  }

  // 3. KASUS B: JAWABAN SALAH / SPAM
  pendingCaptcha.attempts = (pendingCaptcha.attempts || 0) + 1
  if (deleteMessage) await deleteMessage()

  if (pendingCaptcha.attempts >= 3) {
    clearTimeout(pendingCaptcha.timeoutId)
    activeCaptchas.delete(captchaKey)
    await client.message.send(m.chat, {
      conversation: `Jawaban salah 3 kali! ${mention} terbukti bukan manusia atau gagal verifikasi! Keluar sana! 💢💨`
    }, {
      mentions: [sender],
      quote: packHandler
    }).catch(() => {})
    if (kickUser) {
      await kickUser()
    } else {
      await client.group.removeParticipants(m.chat, [sender]).catch(() => {})
    }
    return true
  }

  const sisa = 3 - pendingCaptcha.attempts
  await client.message.send(m.chat, {
    conversation: `Kode salah, ${mention}! Sisa kesempatan: *${sisa}x lagi*!\nKetik .imnotbot (kode) dengan 8 karakter dari gambar dari Device ${pendingCaptcha.deviceId}! 💢`
  }, {
    mentions: [sender],
    quote: packHandler
  }).catch(() => {})

  return true
}

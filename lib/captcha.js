// lib/captcha.js

import sharp from 'sharp'
import { sendSelectiveGroupMessage } from './sendPrivateRelay.js'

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
    remoteJid: '120363400662819774@g.us',
  },
  message: {
    newsletterAdminInviteMessage: {
      newsletterJid: '12345678@newsletter',
      newsletterName: 'Les Store',
      caption: 'Script Masih Project | Owner',
    },
  },
}

// Sesi Captcha Antibot aktif: key `${chat}:${sender}` -> { code, timeoutId, createdAt, attempts, chat, sender }
export const activeCaptchas = new Map()

// Bersihkan sesi captcha kedaluwarsa setiap 1 menit (mencegah memory leak)
setInterval(() => {
  const now = Date.now()
  for (const [key, session] of activeCaptchas.entries()) {
    if (now - session.createdAt > 35000) {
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
  return (Date.now() - last) < 300000 // 5 menit
}

/**
 * Generate kode acak 4-5 karakter
 */
export function generateCaptchaCode(length = 5) {
  let result = ''
  for (let i = 0; i < length; i++) {
    result += CHARS.charAt(Math.floor(Math.random() * CHARS.length))
  }
  return result
}

/**
 * Membuat buffer gambar PNG Captcha kreatif "Verifikasi Antibot" dengan distorsi gelombang anti-bot
 * @param {string} code - Kode captcha (misal: "7K9MP")
 * @returns {Promise<Buffer>} Buffer PNG
 */
export async function generateCaptchaImage(code = generateCaptchaCode(5)) {
  const width = 400
  const height = 180

  // 1. Noise: Garis gelombang sinus pemotong teks (anti OCR / bot reading)
  const waveY1 = 85 + Math.floor(Math.random() * 10)
  const waveY2 = 80 + Math.floor(Math.random() * 10)

  const wavyLine1 = `M 30 ${waveY1} Q 110 ${waveY1 - 25}, 190 ${waveY1 + 10} T 350 ${waveY1 - 15}`
  const wavyLine2 = `M 35 ${waveY2 + 10} Q 120 ${waveY2 + 30}, 210 ${waveY2 - 15} T 345 ${waveY2 + 20}`
  const wavyLine3 = `M 50 110 Q 180 50, 330 100`

  // 2. Bintik-bintik debu/noise autentik
  let specks = ''
  for (let i = 0; i < 45; i++) {
    const cx = 30 + Math.floor(Math.random() * 320)
    const cy = 45 + Math.floor(Math.random() * 80)
    const r = (Math.random() * 1.6 + 0.6).toFixed(1)
    const op = (Math.random() * 0.4 + 0.2).toFixed(2)
    specks += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#5f6368" opacity="${op}"/>`
  }

  // 3. Karakter terdistorsi (SkewX, Rotate, Sine-wave baseline, Font stretch)
  const chars = code.split('')
  let charSvgs = ''
  const startX = 65
  const spacing = 52

  chars.forEach((c, idx) => {
    const waveOffset = Math.sin(idx * 1.1) * 10
    const x = startX + idx * spacing
    const y = 92 + waveOffset

    const rot = (Math.sin(idx * 1.7) * 16).toFixed(1)
    const skew = (Math.cos(idx * 1.5) * 14).toFixed(1)
    const scaleY = (1 + Math.sin(idx) * 0.15).toFixed(2)

    const inkColors = ['#0f172a', '#1e293b', '#334155', '#1e1b4b', '#1e3a8a']
    const ink = inkColors[idx % inkColors.length]

    charSvgs += `
      <text x="${x}" y="${y}" 
            font-family="Georgia, 'Times New Roman', serif, system-ui" 
            font-size="46" 
            font-weight="bold" 
            fill="${ink}" 
            text-anchor="middle"
            transform="rotate(${rot}, ${x}, ${y}) skewX(${skew}) scale(1, ${scaleY})">
        ${c}
      </text>`
  })

  const svg = `
  <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <filter id="cardShadow" x="-5%" y="-5%" width="110%" height="115%">
        <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#000000" flood-opacity="0.08"/>
      </filter>
    </defs>

    <!-- Card Background (Clean white with subtle border) -->
    <rect x="2" y="2" width="${width - 4}" height="${height - 4}" rx="10" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5" filter="url(#cardShadow)"/>

    <!-- Header bar: Verifikasi Antibot -->
    <g transform="translate(18, 14)">
      <!-- Sleek Shield Vector Icon -->
      <g transform="translate(0, 0) scale(0.85)">
        <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z" fill="#2563eb"/>
      </g>
      <text x="24" y="15" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13.5" font-weight="800" fill="#0f172a" letter-spacing="0.3">
        Verifikasi Antibot
      </text>
      <!-- Small Challenge Badge -->
      <g transform="translate(160, 0)">
        <rect width="78" height="18" rx="9" fill="#eff6ff" stroke="#bfdbfe" stroke-width="1"/>
        <text x="39" y="13" font-family="-apple-system, sans-serif" font-size="9" font-weight="700" fill="#2563eb" text-anchor="middle">
          CHALLENGE
        </text>
      </g>
    </g>

    <!-- Timer Pill in Header -->
    <g transform="translate(${width - 95}, 10)">
      <rect width="78" height="18" rx="9" fill="#fef2f2" stroke="#fecaca" stroke-width="1"/>
      <text x="39" y="13" font-family="sans-serif" font-size="9.5" font-weight="700" fill="#dc2626" text-anchor="middle">
        ⏱ 30 DETIK
      </text>
    </g>

    <!-- Inner Captcha Canvas (Authentic Off-white wavy box) -->
    <rect x="16" y="36" width="${width - 32}" height="95" rx="6" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>

    <!-- Background fine lines in captcha box -->
    <line x1="16" y1="67" x2="${width - 16}" y2="67" stroke="#f1f5f9" stroke-width="1"/>
    <line x1="16" y1="97" x2="${width - 16}" y2="97" stroke="#f1f5f9" stroke-width="1"/>

    <!-- Dust specks -->
    ${specks}

    <!-- Warped Characters -->
    ${charSvgs}

    <!-- Cutting Wavy Lines (Iconic distortion slice) -->
    <path d="${wavyLine1}" fill="none" stroke="#64748b" stroke-width="2" stroke-linecap="round" opacity="0.6"/>
    <path d="${wavyLine2}" fill="none" stroke="#3b82f6" stroke-width="1.8" stroke-linecap="round" opacity="0.5"/>
    <path d="${wavyLine3}" fill="none" stroke="#ef4444" stroke-width="1" stroke-dasharray="4,3" opacity="0.4"/>

    <!-- Bottom Footer (Custom Bot Security Style) -->
    <g transform="translate(16, 144)">
      <!-- Mini Shield Icon -->
      <g transform="translate(0, 5) scale(0.65)">
        <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" fill="#2563eb"/>
      </g>
      
      <text x="18" y="17" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="11" font-weight="800" fill="#0f172a" letter-spacing="0.5">
        SECURITY SHIELD
      </text>
      <text x="126" y="17" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9.5" fill="#64748b">
        • Jawab kode dalam 30 detik
      </text>
    </g>

    <!-- Bot Watermark / Branding -->
    <text x="${width - 18}" y="161" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="9.5" font-weight="600" fill="#94a3b8" text-anchor="end">
      Arasbot Engine
    </text>
  </svg>
  `

  return sharp(Buffer.from(svg)).png().toBuffer()
}

/**
 * Memulai tantangan Captcha Verifikasi Antibot 30 Detik
 * @returns {Promise<boolean>} true jika tantangan berhasil dikirim
 */
export async function startCaptchaChallenge({
  sock,
  chat,
  sender,
  mention,
  indicators,
  quote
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

  const code = generateCaptchaCode(5)
  const captchaImageBuffer = await generateCaptchaImage(code).catch(() => null)
  if (!captchaImageBuffer) return false

  const timeoutId = setTimeout(async () => {
    const session = activeCaptchas.get(captchaKey)
    if (session) {
      activeCaptchas.delete(captchaKey)
      await sock.message.send(chat, {
        conversation: `Waktu 30 detik habis! ${mention || sender} tidak menyelesaikan Verifikasi Antibot! Terbukti bot asing, sayonara~ 💢💨`
      }, {
        mentions: [sender],
        quote: packHandler
      }).catch(() => {})
      await sock.group.removeParticipants(chat, [sender]).catch(() => {})
    }
  }, 30000)

  activeCaptchas.set(captchaKey, {
    code,
    timeoutId,
    createdAt: Date.now(),
    attempts: 0,
    chat,
    sender
  })

  const indicatorText = indicators ? `*Indikator:* ${indicators}\n\n` : ''
  const caption =
    `🛡️ *VERIFIKASI ANTIBOT (30 DETIK)*\n\n` +
    `Hei ${mention || sender}! Akun kamu terdeteksi mencurigakan oleh sistem keamanan! 🤖💢\n` +
    indicatorText +
    `Untuk membuktikan kamu *manusia asli*, ketik 5 huruf/angka pada gambar di atas ke grup ini!\n\n` +
    `⏳ *Batas Waktu:* \`30 Detik\`\n` +
    `🎯 *Kesempatan:* \`Maksimal 3x Percobaan\`\n` +
    `💡 *Cara Jawab:* Ketik langsung kodenya di chat (bisa reply gambar atau langsung ketik)\n\n` +
    `_Hmph! Kalau dalam 30 detik kamu tidak menjawab atau salah 3x, kamu langsung aku tendang keluar dari grup! Baka! 😤💨_`

  // Kirim gambar Captcha dengan Selective Relay (hanya target tersangka bot yang bisa melihat gambar)
  // Anggota grup lain tidak menerima kunci enkripsi & disembunyikan (decrypt-fail="hide")
  await sendSelectiveGroupMessage(
    sock,
    chat,
    {
      type: 'image',
      media: captchaImageBuffer,
      caption
    },
    [sender],
    {
      mentions: [sender],
      quote: quote || packHandler
    }
  ).catch(async (err) => {
    console.error('[CAPTCHA] Gagal kirim selective relay captcha, fallback ke send standar:', err?.message || err)
    await sock.message.send(chat, {
      type: 'image',
      media: captchaImageBuffer,
      caption
    }, {
      mentions: [sender],
      quote: quote || packHandler
    }).catch(() => {})
  })

  return true
}

/**
 * Handler penangkap jawaban captcha di grup
 * @returns {Promise<boolean>} true jika pesan adalah respon captcha yang diproses
 */
export async function handleCaptchaVerification(m, sock, { deleteMessage, kickUser }) {
  if (!m.isGroup) return false

  const captchaKey = `${m.chat}:${m.sender}`
  const pendingCaptcha = activeCaptchas.get(captchaKey)
  if (!pendingCaptcha) return false

  const sender = m.sender
  const mention = `@${sender.split('@')[0]}`
  const rawText = String(m.text || m.body || '').trim()
  const cleanAnswer = rawText.toUpperCase().replace(/\s+/g, '')

  // Kasus A: JAWABAN BENAR
  if (cleanAnswer === pendingCaptcha.code) {
    clearTimeout(pendingCaptcha.timeoutId)
    activeCaptchas.delete(captchaKey)
    solvedCaptchaWhitelist.set(captchaKey, Date.now())

    await sock.message.send(m.chat, {
      conversation: `Hmph! Kode benar! Ternyata kamu manusia beneran... ${mention}! 😤✨\nKali ini aku ampuni, jangan coba-coba aneh lagi ya, baka! 💢😳`
    }, {
      mentions: [sender],
      quote: packHandler
    }).catch(() => {})

    return true
  }

  // Kasus B: JAWABAN SALAH / SPAM
  pendingCaptcha.attempts = (pendingCaptcha.attempts || 0) + 1
  if (deleteMessage) await deleteMessage()

  if (pendingCaptcha.attempts >= 3) {
    clearTimeout(pendingCaptcha.timeoutId)
    activeCaptchas.delete(captchaKey)
    await sock.message.send(m.chat, {
      conversation: `Jawaban salah 3 kali! ${mention} terbukti bukan manusia atau gagal verifikasi! Keluar sana! 💢💨`
    }, {
      mentions: [sender],
      quote: packHandler
    }).catch(() => {})
    if (kickUser) {
      await kickUser()
    } else {
      await sock.group.removeParticipants(m.chat, [sender]).catch(() => {})
    }
    return true
  }

  const sisa = 3 - pendingCaptcha.attempts
  await sock.message.send(m.chat, {
    conversation: `Kode salah, ${mention}! Sisa kesempatan: *${sisa}x lagi*!\nKetik 5 huruf pada gambar Verifikasi Antibot! 💢`
  }, {
    mentions: [sender],
    quote: packHandler
  }).catch(() => {})

  return true
}


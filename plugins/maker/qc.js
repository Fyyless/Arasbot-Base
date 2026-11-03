// plugins/maker/qc.js

import { convertToSticker } from '../../lib/exif.js'
import { config } from '../../settings.js'

const VALID_COLORS = [
  'pink', 'blue', 'red', 'green', 'yellow', 'purple', 'darkblue',
  'lightblue', 'ash', 'orange', 'black', 'white', 'teal', 'gold'
]

export default {
  command: 'qc',
  alias: ['quote', 'quotely'],
  category: 'maker',
  description: 'Membuat stiker gelembung chat WhatsApp (Quote Chat).',

  async execute(m, { sock, args }) {
    let text = ''
    let username = 'User'
    let targetSender = m.sender
    let color = 'black'

    // Cek apakah pesan mengutip/reply pesan lain
    if (m.quoted) {
      text = m.quoted.text?.trim() || m.quoted.body?.trim() || args.join(' ').trim()
      username = m.quoted.pushName || m.quoted.sender?.split('@')[0] || 'User'
      targetSender = m.quoted.sender || m.sender

      // Jika ada argumen warna saat me-reply
      if (args[0] && VALID_COLORS.includes(args[0].toLowerCase())) {
        color = args[0].toLowerCase()
      }
    } else {
      let rawText = args.join(' ').trim()
      if (args[0] && VALID_COLORS.includes(args[0].toLowerCase())) {
        color = args[0].toLowerCase()
        rawText = args.slice(1).join(' ').trim()
      }
      text = rawText
      username = m.pushName || m.sender?.split('@')[0] || 'User'
      targetSender = m.sender
    }

    if (!text) {
      return m.reply(
        `Hmph! Masukkan teks yang ingin dijadikan Quote Chat atau reply pesan seseorang! 😤💢\n\n` +
        `• Contoh langsung: \`${m.prefix}${m.command} Halo semuanya!\`\n` +
        `• Dengan warna: \`${m.prefix}${m.command} blue Halo semuanya!\`\n` +
        `• Atau reply pesan orang lain dengan \`${m.prefix}${m.command}\``
      )
    }

    if (text.length > 100) {
      return m.reply('Teks maksimal 100 karakter ya, baka! 😣💢')
    }

    try {
      // Dapatkan foto profil pengirim (jika gagal, gunakan avatar default)
      let avatarUrl = 'https://files.catbox.moe/nwvkbt.png'
      try {
        const cleanTarget = targetSender.replace(/:\d+@/, '@')
        const pp = await sock.profile?.getPictureUrl?.(cleanTarget).catch(() => null)
        if (pp) avatarUrl = pp
      } catch {}

      const apiUrl =
        `https://api.arasbot.my.id/api/maker/qc?text=${encodeURIComponent(text)}` +
        `&username=${encodeURIComponent(username)}` +
        `&avatar=${encodeURIComponent(avatarUrl)}` +
        `&color=${encodeURIComponent(color)}` +
        `&raw=true`

      const res = await fetch(apiUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Arasbot/1.0'
        },
        signal: AbortSignal.timeout(20000)
      })

      if (!res.ok) {
        throw new Error(`API error: ${res.status} ${res.statusText}`)
      }

      const imageBuffer = Buffer.from(await res.arrayBuffer())

      const { buffer: stickerBuffer, isAnimated } = await convertToSticker(imageBuffer, {
        packname: config.botName || 'Arasbot',
        author: username
      })

      await sock.message.send(m.chat, {
        type: 'sticker',
        media: stickerBuffer,
        isAnimated
      }, { quote: m.raw })
    } catch (err) {
      console.error('[MAKER QC ERROR]', err)
      return m.reply('Ugh... gagal membuat Quote Chat! Coba lagi beberapa saat lagi ya! 💥😣')
    }
  }
}

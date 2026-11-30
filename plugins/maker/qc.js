// plugins/maker/qc.js

import { convertToSticker } from '../../lib/exif.js'

const VALID_COLORS = [
  'pink', 'blue', 'red', 'green', 'yellow', 'purple', 'darkblue',
  'lightblue', 'ash', 'orange', 'black', 'white', 'teal', 'gold'
]

export default {
  command: 'qc',
  alias: ['quote', 'quotely'],
  category: 'maker',
  description: 'Membuat stiker gelembung chat WhatsApp (Quote Chat).',

  async execute(m, { client, args }) {
    let color = 'black'
    let rawText = args.join(' ').trim()

    if (args[0] && VALID_COLORS.includes(args[0].toLowerCase())) {
      color = args[0].toLowerCase()
      rawText = args.slice(1).join(' ').trim()
    }

    const text = rawText
    const username = m.pushName || m.sender?.split('@')[0] || 'User'
    const targetSender = m.sender

    if (!text) {
      return m.reply(
        `Hmph! Masukkan teks yang ingin dijadikan Quote Chat, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} Halo semuanya!\`\n` +
        `• Dengan warna: \`${m.prefix}${m.command} blue Halo semuanya!\``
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
        // 1.12: getPictureUrl sudah tidak ada -> pakai getProfilePicture.
        const pp = await client.profile?.getProfilePicture?.(cleanTarget).catch(() => null)
        if (pp?.url) avatarUrl = pp.url
      } catch {}

      const apiUrl =
        `https://api.arasbot.my.id/api/maker/qc?text=${encodeURIComponent(text)}` +
        `&username=${encodeURIComponent(username)}` +
        `&avatar=${encodeURIComponent(avatarUrl)}` +
        `&color=${encodeURIComponent(color)}` +
        `&raw=true`

      const res = await fetch(apiUrl, {
        signal: AbortSignal.timeout(20000)
      })

      if (!res.ok) {
        throw new Error(`API error: ${res.status} ${res.statusText}`)
      }

      const imageBuffer = Buffer.from(await res.arrayBuffer())

      const { buffer: stickerBuffer, isAnimated } = await convertToSticker(imageBuffer, {
        author: username
      })

      await client.message.send(m.chat, {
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


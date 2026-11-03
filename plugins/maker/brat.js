// plugins/maker/brat.js

import { convertToSticker } from '../../lib/exif.js'
import { config } from '../../settings.js'

export default {
  command: 'brat',
  alias: ['sbrat'],
  category: 'maker',
  description: 'Membuat stiker teks gaya album Brat Charli XCX.',

  async execute(m, { sock, args }) {
    const text = args.join(' ').trim() || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!text) {
      return m.reply(
        `Hmph! Masukkan teks yang ingin dijadikan stiker Brat, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} kamu bau\`\n` +
        `• Atau reply pesan seseorang dengan \`${m.prefix}${m.command}\``
      )
    }

    if (text.length > 250) {
      return m.reply('Teks terlalu panjang, maksimal 250 karakter ya! 😣💢')
    }

    try {
      const apiUrl = `https://api.arasbot.my.id/api/maker/brat?text=${encodeURIComponent(text)}&raw=true`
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
        author: config.ownerName || 'LeseX'
      })

      await sock.message.send(m.chat, {
        type: 'sticker',
        media: stickerBuffer,
        isAnimated
      }, { quote: m.raw })
    } catch (err) {
      console.error('[MAKER BRAT ERROR]', err)
      return m.reply('Ugh... gagal membuat stiker Brat! Coba lagi beberapa saat lagi ya! 💥😣')
    }
  }
}

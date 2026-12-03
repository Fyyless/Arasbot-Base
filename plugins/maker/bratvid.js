// plugins/maker/bratvid.js

import { convertToSticker } from '../../lib/exif.js'
import { config } from '../../settings.js'

const API_BASE = 'https://api.arasbot.my.id'
const API_KEY = process.env.ARASBOT_API_KEY || config.apikey || 'arasbot'

export default {
  command: 'bratvid',
  alias: ['bratgif', 'bratvideo', 'sbratvid'],
  category: 'maker',
  description: 'Membuat stiker animasi bergerak teks Brat mengetik.',

  async execute(m, { client, args }) {
    const text = args.join(' ').trim()

    if (!text) {
      return m.reply(
        `Hmph! Masukkan teks yang ingin dijadikan animasi Brat, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} halo semua\``
      )
    }

    if (text.length > 250) {
      return m.reply('Teks terlalu panjang, maksimal 250 karakter ya! 😣💢')
    }

    try {
      const apiUrl =
        `${API_BASE}/api/v1/maker/bratvid` +
        `?apikey=${encodeURIComponent(API_KEY)}&text=${encodeURIComponent(text)}&format=gif`

      const apiRes = await fetch(apiUrl, {
        signal: AbortSignal.timeout(30000),
        headers: { accept: 'application/json' }
      })

      if (!apiRes.ok) {
        throw new Error(`API error: ${apiRes.status} ${apiRes.statusText}`)
      }

      const data = await apiRes.json()
      const mediaUrl = data?.result?.url
      if (!mediaUrl) throw new Error('API tidak mengembalikan URL media.')

      const gifRes = await fetch(mediaUrl, { signal: AbortSignal.timeout(30000) })
      if (!gifRes.ok) throw new Error(`Gagal unduh media: ${gifRes.status}`)

      const gifBuffer = Buffer.from(await gifRes.arrayBuffer())

      const { buffer: stickerBuffer, isAnimated } = await convertToSticker(gifBuffer)

      await client.message.send(m.chat, {
        type: 'sticker',
        media: stickerBuffer,
        isAnimated
      }, { quote: m.raw })
    } catch (err) {
      console.error('[MAKER BRATVID ERROR]', err)
      return m.reply('Ugh... gagal membuat animasi Bratvid! Coba lagi beberapa saat lagi ya! 💥😣')
    }
  }
}


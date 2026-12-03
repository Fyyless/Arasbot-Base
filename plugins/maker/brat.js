// plugins/maker/brat.js

import { convertToSticker } from '../../lib/exif.js'
import { config } from '../../settings.js'

const API_BASE = 'https://api.arasbot.my.id'
const API_KEY = process.env.ARASBOT_API_KEY || config.apikey || 'arasbot'

export default {
  command: 'brat',
  alias: ['sbrat'],
  category: 'maker',
  description: 'Membuat stiker teks gaya album Brat Charli XCX.',

  async execute(m, { client, args }) {
    const text = args.join(' ').trim()

    if (!text) {
      return m.reply(
        `Hmph! Masukkan teks yang ingin dijadikan stiker Brat, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} kamu bau\``
      )
    }

    if (text.length > 250) {
      return m.reply('Teks terlalu panjang, maksimal 250 karakter ya! 😣💢')
    }

    try {
      const apiUrl =
        `${API_BASE}/api/v1/maker/brat` +
        `?apikey=${encodeURIComponent(API_KEY)}&text=${encodeURIComponent(text)}`

      const apiRes = await fetch(apiUrl, {
        signal: AbortSignal.timeout(20000),
        headers: { accept: 'application/json' }
      })

      if (!apiRes.ok) {
        throw new Error(`API error: ${apiRes.status} ${apiRes.statusText}`)
      }

      const data = await apiRes.json()
      const imageUrl = data?.result?.url
      if (!imageUrl) throw new Error('API tidak mengembalikan URL gambar.')

      const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(20000) })
      if (!imgRes.ok) throw new Error(`Gagal unduh gambar: ${imgRes.status}`)

      const imageBuffer = Buffer.from(await imgRes.arrayBuffer())

      const { buffer: stickerBuffer, isAnimated } = await convertToSticker(imageBuffer)

      await client.message.send(m.chat, {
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


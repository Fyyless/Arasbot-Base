// plugins/maker/emojimix.js

import { convertToSticker } from '../../lib/exif.js'
import { config } from '../../settings.js'

function extractTwoEmojis(str) {
  if (!str) return null
  const cleaned = str.replace(/[+_,\s]/g, '').trim()
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
  const graphemes = Array.from(segmenter.segment(cleaned)).map((s) => s.segment)

  if (graphemes.length >= 2) {
    return [graphemes[0], graphemes[1]]
  }
  return null
}

export default {
  command: 'emojimix',
  alias: ['emix', 'mixemoji'],
  category: 'maker',
  description: 'Menggabungkan dua emoji menjadi satu stiker mashup dari Google Emoji Kitchen.',

  async execute(m, { sock, args }) {
    const rawInput = args.join(' ').trim()
    const emojis = extractTwoEmojis(rawInput)

    if (!emojis) {
      return m.reply(
        `Hmph! Masukkan 2 emoji yang ingin kamu gabung, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} 😭+🔥\`\n` +
        `• Atau: \`${m.prefix}${m.command} 😎 🚀\``
      )
    }

    const [emoji1, emoji2] = emojis

    try {
      const apiUrl =
        `https://api.arasbot.my.id/api/maker/emojimix?emoji1=${encodeURIComponent(emoji1)}` +
        `&emoji2=${encodeURIComponent(emoji2)}&raw=true`

      const res = await fetch(apiUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Arasbot/1.0'
        },
        signal: AbortSignal.timeout(20000)
      })

      if (!res.ok) {
        let errMsg = ''
        try {
          const errData = await res.json()
          errMsg = errData.message || ''
        } catch {}

        if (errMsg.includes('tidak didukung') || res.status === 400 || res.status === 500) {
          return m.reply(
            `Ugh... Kombinasi emoji ${emoji1} dan ${emoji2} tidak didukung oleh Google Emoji Kitchen! Coba kombinasi emoji lainnya ya! 😣💢`
          )
        }
        throw new Error(`API error ${res.status}`)
      }

      const imageBuffer = Buffer.from(await res.arrayBuffer())

      const { buffer: stickerBuffer, isAnimated } = await convertToSticker(imageBuffer, {
        packname: config.botName || 'Arasbot',
        author: `${emoji1} + ${emoji2}`
      })

      await sock.message.send(m.chat, {
        type: 'sticker',
        media: stickerBuffer,
        isAnimated
      }, { quote: m.raw })
    } catch (err) {
      console.error('[MAKER EMOJIMIX ERROR]', err)
      return m.reply('Ugh... gagal menggabungkan emoji! Coba kombinasi emoji lainnya ya! 💥😣')
    }
  }
}

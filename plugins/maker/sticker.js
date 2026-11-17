// plugins/maker/sticker.js

import { convertToSticker } from '../../lib/exif.js'

export default {
  command: 'sticker',
  alias: ['s', 'stiker'],
  category: 'maker',
  description: 'Mengubah gambar atau video menjadi stiker WhatsApp dengan metadata EXIF.',

  async execute(m, { client, args }) {
    const targetMsg = m.quoted && (m.quoted.isMedia || m.quoted.mime || m.quoted.type?.includes('Message'))
      ? m.quoted
      : (m.isMedia ? m : (m.quoted || m))

    if (!targetMsg.isMedia && !targetMsg.mime) {
      return m.reply(`Hmph! Mana gambarnya, baka?! 😤💢\nKirim atau reply gambar/video dengan caption \`${m.prefix}${m.command}\` dong!`)
    }

    const mediaBuffer = await targetMsg.download?.()
    if (!mediaBuffer) return m.reply('Ugh... gagal download medianya tahu! Kirim ulang sana! 😣💢')

    // Kustom watermark jika user memasukkan teks format: .s Packname | Author
    const customText = args.join(' ')
    let packname
    let author
    if (customText.includes('|')) {
      const parts = customText.split('|')
      packname = parts[0].trim()
      author = parts[1].trim()
    }

    const { buffer: stickerBuffer, isAnimated } = await convertToSticker(mediaBuffer, {
      packname,
      author
    })

    await client.message.send(m.chat, {
      type: 'sticker',
      media: stickerBuffer,
      isAnimated
    }, { quote: m.raw })
  }
}


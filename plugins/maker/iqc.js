// plugins/maker/iqc.js

export default {
  command: 'iqc',
  alias: ['iphoneqc', 'iosqc'],
  category: 'maker',
  description: 'Membuat gambar tangkapan layar chat WhatsApp bergaya iPhone iOS.',

  async execute(m, { sock, args }) {
    let text = ''
    let replySender = null
    let replyText = null

    if (m.quoted) {
      text = args.join(' ').trim() || 'Hmph! 👀'
      replySender = m.quoted.pushName || m.quoted.sender?.split('@')[0] || 'User'
      replyText = m.quoted.text?.trim() || m.quoted.body?.trim() || null
    } else {
      text = args.join(' ').trim()
    }

    if (!text) {
      return m.reply(
        `Hmph! Masukkan teks yang ingin dijadikan iPhone Quote Chat atau reply pesan seseorang! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} Halo dari iPhone!\`\n` +
        `• Atau reply pesan orang lain dengan \`${m.prefix}${m.command} balasan kamu\``
      )
    }

    if (text.length > 500) {
      return m.reply('Teks maksimal 500 karakter ya! 😣💢')
    }

    try {
      let queryParams = `text=${encodeURIComponent(text)}&raw=true`
      if (replySender && replyText) {
        queryParams += `&reply_sender=${encodeURIComponent(replySender)}&reply_text=${encodeURIComponent(replyText)}`
      }

      const apiUrl = `https://api.arasbot.my.id/api/maker/iqc?${queryParams}`
      const res = await fetch(apiUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Arasbot/1.0'
        },
        signal: AbortSignal.timeout(25000)
      })

      if (!res.ok) {
        throw new Error(`API error: ${res.status} ${res.statusText}`)
      }

      const imageBuffer = Buffer.from(await res.arrayBuffer())

      await sock.message.send(m.chat, {
        type: 'image',
        media: imageBuffer,
        caption: `📱 *iPhone Quote Chat (iOS)*\n\n_Dibuat dengan Arasbot Engine ✨_`
      }, { quote: m.raw })
    } catch (err) {
      console.error('[MAKER IQC ERROR]', err)
      return m.reply('Ugh... gagal membuat iPhone Quote Chat! Coba lagi beberapa saat lagi ya! 💥😣')
    }
  }
}

// plugins/maker/code2image.js

export default {
  command: 'code2image',
  alias: ['code2img', 'carbon', 'rayso'],
  category: 'maker',
  description: 'Mengubah teks kode sumber pemrograman menjadi gambar editor estetik ala Carbon/Ray.so.',

  async execute(m, { sock, args }) {
    const code = args.join(' ').trim() || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!code) {
      return m.reply(
        `Hmph! Masukkan teks kode pemrograman atau reply pesan kode yang ingin diubah jadi gambar, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} console.log("Hello World!")\`\n` +
        `• Atau reply pesan kode seseorang dengan \`${m.prefix}${m.command}\``
      )
    }

    try {
      const apiUrl = `https://api.arasbot.my.id/api/maker/code2image?code=${encodeURIComponent(code)}&raw=true`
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
        caption: `💻 *Code to Image (Ray.so Style)*\n\n_Dibuat dengan Arasbot Engine ✨_`
      }, { quote: m.raw })
    } catch (err) {
      console.error('[MAKER CODE2IMAGE ERROR]', err)
      return m.reply('Ugh... gagal merender gambar kode! Coba lagi beberapa saat lagi ya! 💥😣')
    }
  }
}

// plugins/download/ytmusic.js

export default {
  command: 'play',
  alias: ['playmusic'],
  category: 'download',
  description: 'Mengunduh audio MP3 dari YouTube atau mencari lagu berdasarkan judul.',
  help: '<judul_lagu/url_youtube>',
  typing: true,

  async execute(m, { sock, args }) {
    const input = args.join(' ').trim() || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!input) {
      return m.reply(
        `Hmph! Masukkan judul lagu atau link YouTube yang ingin diunduh audionya, baka! 😤💢\n\n` +
        `• Berdasarkan Judul: \`${m.prefix}${m.command} Blue Bird Naruto\`\n` +
        `• Berdasarkan URL: \`${m.prefix}${m.command} https://youtu.be/xxxx\``
      )
    }

    const isUrl = /https?:\/\//i.test(input)
    const param = isUrl ? `url=${encodeURIComponent(input)}` : `query=${encodeURIComponent(input)}`

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/ytmusic?${param}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result || !data.result.download) {
        throw new Error(data.message || 'Audio tidak dapat diekstrak atau tautan unduh tidak valid.')
      }

      const { title, author, duration, thumbnail, download } = data.result

      await m.reply(
        `🎵 *YOUTUBE MUSIC AUDIO*\n\n` +
        `📌 *Judul:* ${title || '-'}\n` +
        `👤 *Artis:* ${author || '-'}\n` +
        `⏱️ *Durasi:* ${duration || '-'}\n\n` +
        `_Sedang mengirim file audio MP3... Tunggu sebentar ya, baka! 🎧✨_`
      )

      const audioRes = await fetch(download, { signal: AbortSignal.timeout(60000) })
      const audioBuffer = Buffer.from(await audioRes.arrayBuffer())

      return sock.message.send(m.chat, {
        type: 'audio',
        media: audioBuffer,
        mimetype: 'audio/mp4',
        ptt: false
      }, { quote: m.raw })
    } catch (err) {
      console.error('[DOWNLOAD YTMUSIC ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh audio YouTube! ${err.message || 'Coba periksa kembali query kamu!'} 😣💢`)
    }
  }
}

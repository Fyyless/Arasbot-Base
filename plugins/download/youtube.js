// plugins/download/youtube.js

export default {
  command: 'youtube',
  alias: ['yt', 'ytdl', 'ytv', 'ytvideo'],
  category: 'download',
  description: 'Mengunduh video YouTube dengan pilihan resolusi terbaik melalui Vavel engine.',
  help: '<url_youtube>',
  typing: true,

  async execute(m, { sock, args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan video YouTube yang ingin diunduh, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://www.youtube.com/watch?v=xxxx\`\n` +
        `• Atau: \`${m.prefix}${m.command} https://youtu.be/xxxx\``
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/youtube?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result) {
        throw new Error(data.message || 'Gagal mengekstrak video YouTube.')
      }

      const { Title, Channel, Duration, tumbnail, video } = data.result

      // Cari kualitas video yang memiliki download_url
      const availableVideos = Array.isArray(video) ? video.filter((v) => v.download_url) : []
      const chosenVideo = availableVideos.find((v) => v.quality === '720p' || v.quality === '480p') || availableVideos[0]

      if (!chosenVideo?.download_url) {
        throw new Error('Link unduhan video YouTube tidak dapat digenerate saat ini.')
      }

      const caption =
        `🎬 *YOUTUBE VIDEO DOWNLOADER*\n\n` +
        `📌 *Judul:* ${Title || '-'}\n` +
        `📺 *Channel:* ${Channel || '-'}\n` +
        `⏱️ *Durasi:* ${Duration || '-'}\n` +
        `📊 *Kualitas:* \`${chosenVideo.quality || 'Default'}\` ${chosenVideo.size ? `(${chosenVideo.size})` : ''}\n\n` +
        `_Hmph! Nih videonya, jangan lupa tonton sampai selesai ya, baka! 😤✨_`

      // Coba download file video langsung bila ukuran terjangkau
      try {
        const vidRes = await fetch(chosenVideo.download_url, { signal: AbortSignal.timeout(60000) })
        const contentLength = Number(vidRes.headers.get('content-length') || 0)

        // Jika ukuran di atas 65MB, kirim direct link teks agar tidak memory overflow
        if (contentLength > 65 * 1024 * 1024) {
          return m.reply(
            `${caption}\n\n` +
            `⚠️ *Ukuran file cukup besar (${(contentLength / (1024 * 1024)).toFixed(1)} MB)!*\n` +
            `Silakan unduh langsung melalui tautan berikut:\n👉 ${chosenVideo.download_url}`
          )
        }

        const vidBuffer = Buffer.from(await vidRes.arrayBuffer())

        return sock.message.send(m.chat, {
          type: 'video',
          media: vidBuffer,
          mimetype: 'video/mp4',
          caption
        }, { quote: m.raw })
      } catch (dlErr) {
        // Fallback jika buffer download gagal: kirim thumbnail + direct download link
        if (tumbnail) {
          try {
            const thumbRes = await fetch(tumbnail, { signal: AbortSignal.timeout(15000) })
            const thumbBuffer = Buffer.from(await thumbRes.arrayBuffer())
            return sock.message.send(m.chat, {
              type: 'image',
              media: thumbBuffer,
              caption: `${caption}\n\n🚀 *Direct Link Unduhan:*\n${chosenVideo.download_url}`
            }, { quote: m.raw })
          } catch (_) {}
        }

        return m.reply(`${caption}\n\n🚀 *Direct Link Unduhan:*\n${chosenVideo.download_url}`)
      }
    } catch (err) {
      console.error('[DOWNLOAD YOUTUBE ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh video YouTube! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

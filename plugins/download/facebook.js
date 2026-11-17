// plugins/download/facebook.js

export default {
  command: 'facebook',
  alias: ['fb', 'fbdl', 'fbvideo'],
  category: 'download',
  description: 'Mengunduh video Facebook HD/SD melalui SnapSave engine.',
  help: '<url_facebook>',
  typing: true,

  async execute(m, { client, args }) {
    const rawInput = args[0]?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan video Facebook yang ingin diunduh, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://www.facebook.com/watch?v=xxxx\``
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/facebook?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result || !data.result.download) {
        throw new Error(data.message || 'Gagal mengekstrak video Facebook.')
      }

      const { title, download } = data.result

      const caption =
        `📽️ *FACEBOOK VIDEO DOWNLOADER*\n\n` +
        `📌 *Judul:* ${title || 'Facebook Video'}\n\n` +
        `_Nih videonya udah aku unduhin, jangan lupa bilang makasih ya, baka! 😤✨_`

      const vidRes = await fetch(download, { signal: AbortSignal.timeout(60000) })
      const contentLength = Number(vidRes.headers.get('content-length') || 0)

      if (contentLength > 65 * 1024 * 1024) {
        return m.reply(
          `${caption}\n\n` +
          `⚠️ *Ukuran video cukup besar (${(contentLength / (1024 * 1024)).toFixed(1)} MB)!*\n` +
          `Silakan unduh langsung melalui tautan berikut:\n👉 ${download}`
        )
      }

      const vidBuffer = Buffer.from(await vidRes.arrayBuffer())

      return client.message.send(m.chat, {
        type: 'video',
        media: vidBuffer,
        mimetype: 'video/mp4',
        caption
      }, { quote: m.raw })
    } catch (err) {
      console.error('[DOWNLOAD FACEBOOK ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh video Facebook! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

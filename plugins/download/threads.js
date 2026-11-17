// plugins/download/threads.js

export default {
  command: 'threads',
  alias: ['threadsdl'],
  category: 'download',
  description: 'Mengunduh video atau foto postingan Threads Meta.',
  help: '<url_threads>',
  typing: true,

  async execute(m, { client, args }) {
    const rawInput = args[0]?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan postingan Threads yang ingin diunduh, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://www.threads.net/@user/post/xxxx\``
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/threads?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result) {
        throw new Error(data.message || 'Media Threads tidak ditemukan atau postingan bersifat privat.')
      }

      const { caption: postCaption, author, download, type, media } = data.result
      const primaryMedia = (Array.isArray(media) && media[0]) || { url: download, type }
      const dlUrl = primaryMedia.url || download

      if (!dlUrl) {
        throw new Error('Link unduhan Threads tidak valid.')
      }

      const caption =
        `🧵 *THREADS MEDIA DOWNLOADER*\n\n` +
        `👤 *Pembuat:* @${author?.username || '-'}\n` +
        `📝 *Teks:* ${postCaption ? `"${postCaption.substring(0, 150)}..."` : '-'}\n\n` +
        `_Hmph! Nih media Threads-nya, jangan lupa simpan baik-baik ya, baka! 😤✨_`

      const dlRes = await fetch(dlUrl, { signal: AbortSignal.timeout(45000) })
      const contentLength = Number(dlRes.headers.get('content-length') || 0)

      if (contentLength > 65 * 1024 * 1024) {
        return m.reply(
          `${caption}\n\n` +
          `⚠️ *Ukuran media cukup besar (${(contentLength / (1024 * 1024)).toFixed(1)} MB)!*\n` +
          `Silakan unduh langsung melalui tautan berikut:\n👉 ${dlUrl}`
        )
      }

      const buffer = Buffer.from(await dlRes.arrayBuffer())

      if (primaryMedia.type === 'video') {
        return client.message.send(m.chat, {
          type: 'video',
          media: buffer,
          mimetype: 'video/mp4',
          caption
        }, { quote: m.raw })
      }

      return client.message.send(m.chat, {
        type: 'image',
        media: buffer,
        mimetype: 'image/jpeg',
        caption
      }, { quote: m.raw })
    } catch (err) {
      console.error('[DOWNLOAD THREADS ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh media Threads! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

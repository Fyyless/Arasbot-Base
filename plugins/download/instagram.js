// plugins/download/instagram.js

export default {
  command: 'instagram',
  alias: ['ig', 'igdl', 'reel', 'igvideo'],
  category: 'download',
  description: 'Mengunduh video Reels, foto post, atau video Instagram via FastDL.',
  help: '<url_instagram>',
  typing: true,

  async execute(m, { client, args }) {
    const rawInput = args[0]?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan postingan atau Reels Instagram yang ingin diunduh, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://www.instagram.com/reel/xxxx/\``
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/instagram?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result || !Array.isArray(data.result.media) || data.result.media.length === 0) {
        throw new Error(data.message || 'Media Instagram tidak ditemukan atau akun bersifat privat.')
      }

      const { type, total_media, media } = data.result
      const caption =
        `📸 *INSTAGRAM DOWNLOADER*\n\n` +
        `🏷️ *Tipe Konten:* \`${type || 'Media'}\`\n` +
        `📦 *Total Media:* \`${total_media || media.length}\`\n\n` +
        `_Hmph! Nih medianya udah aku ambilin, jangan lupa bilang makasih ya, baka! 😤✨_`

      // Kirim media (maksimal 5 item bila carousel agar tidak spamming/OOM)
      const maxItems = Math.min(media.length, 5)

      for (let i = 0; i < maxItems; i++) {
        const item = media[i]
        try {
          const dlRes = await fetch(item.url, { signal: AbortSignal.timeout(40000) })
          const contentLength = Number(dlRes.headers.get('content-length') || 0)

          if (contentLength > 65 * 1024 * 1024) {
            await m.reply(
              `${i === 0 ? caption + '\n\n' : ''}` +
              `⚠️ *Media ke-${i + 1} cukup besar (${(contentLength / (1024 * 1024)).toFixed(1)} MB)!*\n` +
              `Silakan unduh langsung:\n👉 ${item.url}`
            )
            continue
          }

          const buffer = Buffer.from(await dlRes.arrayBuffer())

          if (item.type === 'video') {
            await client.message.send(m.chat, {
              type: 'video',
              media: buffer,
              mimetype: 'video/mp4',
              caption: i === 0 ? caption : undefined
            }, { quote: i === 0 ? m.raw : undefined })
          } else {
            await client.message.send(m.chat, {
              type: 'image',
              media: buffer,
              mimetype: 'image/jpeg',
              caption: i === 0 ? caption : undefined
            }, { quote: i === 0 ? m.raw : undefined })
          }

          if (maxItems > 1) {
            await new Promise((r) => setTimeout(r, 600))
          }
        } catch (_) {}
      }
    } catch (err) {
      console.error('[DOWNLOAD INSTAGRAM ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh media Instagram! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

// plugins/download/x.js

export default {
  command: 'x',
  alias: ['twitter', 'xdl', 'twdl'],
  category: 'download',
  description: 'Mengunduh video atau foto dari tweet Twitter / X.',
  help: '<url_twitter_x>',
  typing: true,

  async execute(m, { client, args }) {
    const rawInput = args[0]?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan tweet Twitter / X yang ingin diunduh, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://x.com/user/status/xxxx\``
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/x?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result) {
        throw new Error(data.message || 'Media tweet tidak ditemukan atau akun bersifat privat.')
      }

      const { text, author, download, media } = data.result

      const caption =
        `🐦 *TWITTER / X DOWNLOADER*\n\n` +
        `👤 *Pembuat:* ${author?.name || '-'} (@${author?.screen_name || '-'})\n` +
        `📝 *Teks:* ${text ? `"${text.substring(0, 180)}..."` : '-'}\n\n` +
        `_Hmph! Nih media Twitter-nya, jangan lupa simpan baik-baik ya, baka! 😤✨_`

      const primaryMedia = (Array.isArray(media) && media[0]) || { url: download, type: 'video' }
      const dlUrl = primaryMedia.url || download

      if (!dlUrl) {
        throw new Error('Tautan unduh media Twitter tidak valid.')
      }

      const dlRes = await fetch(dlUrl, { signal: AbortSignal.timeout(60000) })
      const contentLength = Number(dlRes.headers.get('content-length') || 0)

      if (contentLength > 65 * 1024 * 1024) {
        return m.reply(
          `${caption}\n\n` +
          `⚠️ *Ukuran media cukup besar (${(contentLength / (1024 * 1024)).toFixed(1)} MB)!*\n` +
          `Silakan unduh langsung melalui tautan berikut:\n👉 ${dlUrl}`
        )
      }

      const buffer = Buffer.from(await dlRes.arrayBuffer())

      if (primaryMedia.type === 'photo') {
        return client.message.send(m.chat, {
          type: 'image',
          media: buffer,
          mimetype: 'image/jpeg',
          caption
        }, { quote: m.raw })
      }

      return client.message.send(m.chat, {
        type: 'video',
        media: buffer,
        mimetype: 'video/mp4',
        caption
      }, { quote: m.raw })
    } catch (err) {
      console.error('[DOWNLOAD X ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh media dari Twitter / X! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

// plugins/download/pinterest.js

export default {
  command: 'pinterestdl',
  alias: ['pindl', 'pinvideo', 'pindownload'],
  category: 'download',
  description: 'Mengunduh foto resolusi tinggi atau video dari tautan Pin Pinterest.',
  help: '<url_pinterest>',
  typing: true,

  async execute(m, { sock, args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan Pin Pinterest yang ingin kamu unduh, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://pin.it/xxxx\`\n` +
        `• Atau: \`${m.prefix}${m.command} https://www.pinterest.com/pin/xxxx/\``
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/pinterest?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result) {
        throw new Error(data.message || 'Media pin Pinterest tidak dapat diekstrak.')
      }

      const { title, description, type, media } = data.result
      const primary = (Array.isArray(media) && media[0]) || {}
      const dlUrl = primary.download_url

      if (!dlUrl) {
        throw new Error('Tautan unduh pin Pinterest tidak ditemukan.')
      }

      const caption =
        `📌 *PINTEREST DOWNLOADER*\n\n` +
        `🏷️ *Judul:* ${title || description || '-'}\n` +
        `📦 *Tipe:* \`${type || primary.type || 'Media'}\`\n\n` +
        `_Hmph! Nih medianya udah aku ambilin langsung dari Pinterest, baka! 😤✨_`

      const dlRes = await fetch(dlUrl, { signal: AbortSignal.timeout(45000) })
      const buffer = Buffer.from(await dlRes.arrayBuffer())

      if (type === 'video' || primary.type === 'video') {
        return sock.message.send(m.chat, {
          type: 'video',
          media: buffer,
          mimetype: 'video/mp4',
          caption
        }, { quote: m.raw })
      }

      return sock.message.send(m.chat, {
        type: 'image',
        media: buffer,
        mimetype: 'image/jpeg',
        caption
      }, { quote: m.raw })
    } catch (err) {
      console.error('[DOWNLOAD PINTEREST ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh media Pinterest! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

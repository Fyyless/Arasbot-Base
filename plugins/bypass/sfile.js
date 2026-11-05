// plugins/bypass/sfile.js

export default {
  command: 'sfile',
  alias: ['sfilemobi', 'sfiledl'],
  category: 'bypass',
  description: 'Mendapatkan link unduhan langsung (direct link) file dari Sfile.co / Sfile.mobi.',
  help: '<url_sfile>',
  typing: true,

  async execute(m, { args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan file Sfile yang ingin kamu dapatkan direct link-nya, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://sfile.co/qTdkuCOlKig\`\n` +
        `• Atau reply pesan seseorang yang berisi link Sfile!`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/bypass/sfile?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(25000) })
      const data = await res.json()

      if (!data.status || !data.result?.download) {
        throw new Error(data.message || 'Gagal mendapatkan direct link Sfile.')
      }

      const { filename, size, mimetype, upload_date, author, downloads, download } = data.result
      const text =
        `📁 *SFILE DIRECT LINK*\n\n` +
        `📄 *Nama File:* ${filename || '-'}\n` +
        `📦 *Ukuran:* \`${size || '-'}\`\n` +
        `🏷️ *Tipe:* \`${mimetype || '-'}\`\n` +
        `📅 *Diupload:* ${upload_date || '-'}\n` +
        `👤 *Pengunggah:* ${author || '-'}\n` +
        `📥 *Total Unduhan:* ${downloads || '-'}\n\n` +
        `🚀 *Direct Download Link:*\n${download}\n\n` +
        `_Tautan unduh langsung siap dipakai! Cepat unduh sana, baka! 😤📥_`

      return m.reply(text)
    } catch (err) {
      console.error('[BYPASS SFILE ERROR]', err)
      return m.reply(`Ugh... Gagal menyelesaikan direct link Sfile! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}


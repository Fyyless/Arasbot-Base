// plugins/download/gdrive.js

export default {
  command: 'gdrive',
  alias: ['gd', 'gddl', 'googledrive'],
  category: 'download',
  description: 'Mendapatkan link unduh langsung (direct link) file dari Google Drive.',
  help: '<url_gdrive>',
  typing: true,

  async execute(m, { args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan Google Drive yang ingin kamu unduh langsung, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://drive.google.com/file/d/xxxx/view\`\n` +
        `• Atau reply pesan seseorang yang berisi link Google Drive!`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/gdrive?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(30000) })
      const data = await res.json()

      if (!data.status || !data.result || !data.result.download) {
        throw new Error(data.message || 'Gagal mengekstrak direct link Google Drive.')
      }

      const { filename, filesize, mimetype, download, original_url } = data.result

      const text =
        `📁 *GOOGLE DRIVE DIRECT DOWNLOAD*\n\n` +
        `📄 *Nama File:* ${filename || '-'}\n` +
        `📦 *Ukuran:* \`${filesize || '-'}\`\n` +
        `🏷️ *Tipe:* \`${mimetype || '-'}\`\n` +
        `🔗 *URL Asal:* \`${original_url || targetUrl}\`\n\n` +
        `🚀 *Direct Download Link:*\n${download}\n\n` +
        `_Hmph! Tautan langsung Google Drive sudah siap diunduh, jangan lelet ya, baka! 😤📥_`

      return m.reply(text)
    } catch (err) {
      console.error('[DOWNLOAD GDRIVE ERROR]', err)
      return m.reply(`Ugh... Gagal menyelesaikan link Google Drive! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

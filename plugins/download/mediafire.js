// plugins/download/mediafire.js

export default {
  command: 'mediafire',
  alias: ['mf', 'mfdl'],
  category: 'download',
  description: 'Mendapatkan link unduh langsung (direct link) file dari Mediafire.',
  help: '<url_mediafire>',
  typing: true,

  async execute(m, { args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan Mediafire yang ingin kamu unduh langsung, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://www.mediafire.com/file/xxxx/file.zip\`\n` +
        `• Atau reply pesan seseorang yang berisi tautan Mediafire!`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/mediafire?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(30000) })
      const data = await res.json()

      if (!data.status || !data.result || !data.result.download) {
        throw new Error(data.message || 'Gagal mengekstrak direct link Mediafire.')
      }

      const { filename, filesize, download, original_url } = data.result

      const text =
        `🔥 *MEDIAFIRE DIRECT DOWNLOAD*\n\n` +
        `📄 *Nama File:* ${filename || '-'}\n` +
        `📦 *Ukuran:* \`${filesize || '-'}\`\n` +
        `🔗 *URL Asal:* \`${original_url || targetUrl}\`\n\n` +
        `🚀 *Direct Download Link:*\n${download}\n\n` +
        `_Hmph! Tinggal klik tautan di atas untuk unduh langsung tanpa ribet iklan, baka! 😤📥_`

      return m.reply(text)
    } catch (err) {
      console.error('[DOWNLOAD MEDIAFIRE ERROR]', err)
      return m.reply(`Ugh... Gagal menyelesaikan link Mediafire! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

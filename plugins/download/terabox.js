// plugins/download/terabox.js

export default {
  command: 'terabox',
  alias: ['teradl'],
  category: 'download',
  description: 'Mendapatkan link unduh langsung (direct link) file dari TeraBox tanpa aplikasi.',
  help: '<url_terabox>',
  typing: true,

  async execute(m, { args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan TeraBox yang ingin kamu unduh langsung, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://teraboxapp.com/s/xxxx\`\n` +
        `• Atau reply pesan seseorang yang berisi link TeraBox!`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/terabox?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result || !data.result.download) {
        throw new Error(data.message || 'Gagal mengekstrak direct link TeraBox.')
      }

      const { filename, filesize, download, share_url } = data.result

      const text =
        `📦 *TERABOX DIRECT DOWNLOAD*\n\n` +
        `📄 *Nama File:* ${filename || '-'}\n` +
        `📊 *Ukuran:* \`${filesize ? `${(Number(filesize) / (1024 * 1024)).toFixed(1)} MB` : '-'}\`\n` +
        `🔗 *URL Asal:* \`${share_url || targetUrl}\`\n\n` +
        `🚀 *Direct Download Link:*\n${download}\n\n` +
        `_Hmph! Gak perlu download aplikasi TeraBox lagi kan? Cepat unduh sana, baka! 😤📥_`

      return m.reply(text)
    } catch (err) {
      console.error('[DOWNLOAD TERABOX ERROR]', err)
      return m.reply(`Ugh... Gagal menyelesaikan link TeraBox! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

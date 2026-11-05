// plugins/bypass/bicolink.js

export default {
  command: 'bicolink',
  alias: ['bclnk', 'bicosafe'],
  category: 'bypass',
  description: 'Membypass shortlink Bicolink / Bicosafe / Bclnk untuk mendapatkan URL tujuan akhir.',
  help: '<url_bicolink>',
  typing: true,

  async execute(m, { args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan link Bicolink yang ingin kamu bypass, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://bicosafe.com/2tgt\`\n` +
        `• Atau reply pesan seseorang yang berisi link Bicolink!`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/bypass/bicolink?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(30000) })
      const data = await res.json()

      if (!data.status || !data.result?.destination_url) {
        throw new Error(data.message || 'Gagal mengekstrak link tujuan Bicolink.')
      }

      const resUrl = data.result.destination_url
      const text =
        `🔓 *BICOLINK BYPASS RESULT*\n\n` +
        `🔗 *URL Asal:* \`${data.result.original_url || targetUrl}\`\n` +
        `🎯 *Tautan Tujuan:*\n${resUrl}\n\n` +
        `_Hmph! Tautan tujuan sudah berhasil dibuka, jangan tersesat lagi ya, baka! 😤✨_`

      return m.reply(text)
    } catch (err) {
      console.error('[BYPASS BICOLINK ERROR]', err)
      return m.reply(`Ugh... Gagal membypass Bicolink! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}


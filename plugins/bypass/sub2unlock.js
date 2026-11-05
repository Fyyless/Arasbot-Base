// plugins/bypass/sub2unlock.js

export default {
  command: 'sub2unlock',
  alias: ['sub4unlock', 's2u'],
  category: 'bypass',
  description: 'Membypass tautan Sub2unlock / Sub4unlock tanpa harus subscribe YouTube.',
  help: '<url_sub2unlock>',
  typing: true,

  async execute(m, { args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan Sub2unlock yang ingin kamu bypass, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://sub2unlock.me/QY5YAj2\`\n` +
        `• Atau reply pesan seseorang yang berisi link Sub2unlock!`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/bypass/sub2unlock?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(25000) })
      const data = await res.json()

      if (!data.status || !data.result?.destination_url) {
        throw new Error(data.message || 'Gagal membuka kunci Sub2unlock.')
      }

      const resUrl = data.result.destination_url
      const text =
        `🔓 *SUB2UNLOCK BYPASS RESULT*\n\n` +
        `🔗 *URL Asal:* \`${data.result.original_url || targetUrl}\`\n` +
        `🎯 *Tautan Tujuan:*\n${resUrl}\n\n` +
        `_Gak perlu buang waktu subscribe channel orang, tautan aslinya udah kubuka! 😤✨_`

      return m.reply(text)
    } catch (err) {
      console.error('[BYPASS SUB2UNLOCK ERROR]', err)
      return m.reply(`Ugh... Gagal membypass Sub2unlock! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}


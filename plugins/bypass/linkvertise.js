// plugins/bypass/linkvertise.js

export default {
  command: 'linkvertise',
  alias: ['linkvert', 'directlink'],
  category: 'bypass',
  description: 'Membypass tautan Linkvertise / Link-to / Direct-link tanpa harus melihat iklan.',
  help: '<url_linkvertise>',
  typing: true,

  async execute(m, { args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan Linkvertise yang ingin kamu bypass, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://linkvertise.com/1059748/cAIn5EqCWSiL\`\n` +
        `• Atau reply pesan seseorang yang berisi link Linkvertise!`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/bypass/linkvertise?url=${encodeURIComponent(targetUrl)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(30000) })
      const data = await res.json()

      if (!data.status || !data.result?.destination_url) {
        throw new Error(data.message || 'Gagal mengekstrak link tujuan Linkvertise.')
      }

      const { title, destination_url, target_host, publisher } = data.result
      let text = `🔓 *LINKVERTISE BYPASS RESULT*\n\n`
      if (title) text += `📌 *Judul:* ${title}\n`
      if (target_host) text += `🌐 *Target Host:* \`${target_host}\`\n`
      if (publisher?.name) text += `👤 *Publisher:* ${publisher.name}\n`
      text += `🎯 *Tautan Tujuan:*\n${destination_url}\n\n`
      text += `_Gak perlu ribet nunggu dan lewati iklan lelet lagi kan? Bilang makasih dong, baka! 😤✨_`

      return m.reply(text)
    } catch (err) {
      console.error('[BYPASS LINKVERTISE ERROR]', err)
      return m.reply(`Ugh... Gagal membypass Linkvertise! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}


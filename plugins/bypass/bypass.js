// plugins/bypass/bypass.js

const BICOLINK_REGEX = /(?:bicolink\.(?:com|net)|bicosafe\.com|bclnk\.net)/i
const LINKVERTISE_REGEX = /(?:linkvertise\.(?:com|net|download)|link-to\.net|up-to-down\.net|direct-link\.net|file-link\.net)/i
const SFILE_REGEX = /(?:sfile\.(?:co|mobi|org))/i
const SUB2UNLOCK_REGEX = /(?:sub[24]unlock\.(?:com|net|me|io))/i

export default {
  command: 'bypass',
  alias: ['unshorten', 'solve', 'bypasser'],
  category: 'bypass',
  description: 'Membypass dan melewati berbagai shortlink (Bicolink, Linkvertise, Sfile, Sub2unlock).',
  help: '<url_shortlink>',
  typing: true,

  async execute(m, { args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan shortlink yang ingin kamu bypass, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://bicosafe.com/xxxx\`\n` +
        `• Atau reply pesan yang berisi link dengan \`${m.prefix}${m.command}\`\n\n` +
        `*Layanan yang Didukung:*\n` +
        `1. Bicolink (*bicolink.com, bicosafe.com, bclnk.net*)\n` +
        `2. Linkvertise (*linkvertise.com, link-to.net, direct-link.net*)\n` +
        `3. Sfile.mobi (*sfile.co, sfile.mobi*)\n` +
        `4. Sub2unlock (*sub2unlock.me, sub4unlock.com*)`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    // 1. Deteksi Bicolink
    if (BICOLINK_REGEX.test(targetUrl)) {
      return handleBicolink(m, targetUrl)
    }

    // 2. Deteksi Linkvertise
    if (LINKVERTISE_REGEX.test(targetUrl)) {
      return handleLinkvertise(m, targetUrl)
    }

    // 3. Deteksi Sfile
    if (SFILE_REGEX.test(targetUrl)) {
      return handleSfile(m, targetUrl)
    }

    // 4. Deteksi Sub2unlock
    if (SUB2UNLOCK_REGEX.test(targetUrl)) {
      return handleSub2unlock(m, targetUrl)
    }

    // 5. Jika tidak cocok dengan pola yang dikenal, coba auto-probe satu per satu
    return handleAutoProbe(m, targetUrl)
  }
}

async function handleBicolink(m, targetUrl) {
  try {
    const apiUrl = `https://api.arasbot.my.id/api/bypass/bicolink?url=${encodeURIComponent(targetUrl)}`
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(30000) })
    const data = await res.json()

    if (!data.status || !data.result?.destination_url) {
      throw new Error(data.message || 'Gagal mengekstrak link tujuan Bicolink.')
    }

    const resUrl = data.result.destination_url
    const text =
      `🔓 *BICOLINK BYPASSER*\n\n` +
      `🔗 *URL Asal:* \`${data.result.original_url || targetUrl}\`\n` +
      `🎯 *Tautan Tujuan:*\n${resUrl}\n\n` +
      `_Hmph! Tautan tujuan sudah berhasil dibuka, jangan tersesat lagi ya, baka! 😤✨_`

    return m.reply(text)
  } catch (err) {
    console.error('[BYPASS BICOLINK ERROR]', err)
    return m.reply(`Ugh... Gagal membypass Bicolink! ${err.message || 'Coba lagi nanti!'} 😣💢`)
  }
}

async function handleLinkvertise(m, targetUrl) {
  try {
    const apiUrl = `https://api.arasbot.my.id/api/bypass/linkvertise?url=${encodeURIComponent(targetUrl)}`
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(30000) })
    const data = await res.json()

    if (!data.status || !data.result?.destination_url) {
      throw new Error(data.message || 'Gagal mengekstrak link tujuan Linkvertise.')
    }

    const { title, destination_url, target_host, publisher } = data.result
    let text = `🔓 *LINKVERTISE BYPASSER*\n\n`
    if (title) text += `📌 *Judul:* ${title}\n`
    if (target_host) text += `🌐 *Target Host:* \`${target_host}\`\n`
    if (publisher?.name) text += `👤 *Publisher:* ${publisher.name}\n`
    text += `🎯 *Tautan Tujuan:*\n${destination_url}\n\n`
    text += `_Gak perlu ribet lewati iklan lelet lagi kan? Bilang makasih dong, baka! 😤✨_`

    return m.reply(text)
  } catch (err) {
    console.error('[BYPASS LINKVERTISE ERROR]', err)
    return m.reply(`Ugh... Gagal membypass Linkvertise! ${err.message || 'Coba lagi nanti!'} 😣💢`)
  }
}

async function handleSfile(m, targetUrl) {
  try {
    const apiUrl = `https://api.arasbot.my.id/api/bypass/sfile?url=${encodeURIComponent(targetUrl)}`
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(25000) })
    const data = await res.json()

    if (!data.status || !data.result?.download) {
      throw new Error(data.message || 'Gagal mendapatkan direct link Sfile.')
    }

    const { filename, size, mimetype, upload_date, author, downloads, download } = data.result
    const text =
      `📁 *SFILE DIRECT RESOLVER*\n\n` +
      `📄 *Nama File:* ${filename || '-'}\n` +
      `📦 *Ukuran:* \`${size || '-'}\`\n` +
      `🏷️ *Tipe:* \`${mimetype || '-'}\`\n` +
      `📅 *Diupload:* ${upload_date || '-'}\n` +
      `👤 *Pengunggah:* ${author || '-'}\n` +
      `📥 *Total Unduhan:* ${downloads || '-'}\n\n` +
      `🚀 *Direct Download Link:*\n${download}\n\n` +
      `_Tautan unduh langsung sudah siap! Cepat unduh sana, baka! 😤📥_`

    return m.reply(text)
  } catch (err) {
    console.error('[BYPASS SFILE ERROR]', err)
    return m.reply(`Ugh... Gagal menyelesaikan direct link Sfile! ${err.message || 'Coba lagi nanti!'} 😣💢`)
  }
}

async function handleSub2unlock(m, targetUrl) {
  try {
    const apiUrl = `https://api.arasbot.my.id/api/bypass/sub2unlock?url=${encodeURIComponent(targetUrl)}`
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(25000) })
    const data = await res.json()

    if (!data.status || !data.result?.destination_url) {
      throw new Error(data.message || 'Gagal membuka kunci Sub2unlock.')
    }

    const resUrl = data.result.destination_url
    const text =
      `🔓 *SUB2UNLOCK BYPASSER*\n\n` +
      `🔗 *URL Asal:* \`${data.result.original_url || targetUrl}\`\n` +
      `🎯 *Tautan Tujuan:*\n${resUrl}\n\n` +
      `_Gak perlu buang waktu subscribe channel orang, tautan aslinya udah kubuka! 😤✨_`

    return m.reply(text)
  } catch (err) {
    console.error('[BYPASS SUB2UNLOCK ERROR]', err)
    return m.reply(`Ugh... Gagal membypass Sub2unlock! ${err.message || 'Coba lagi nanti!'} 😣💢`)
  }
}

async function handleAutoProbe(m, targetUrl) {
  const endpoints = [
    { name: 'Bicolink', fn: handleBicolink },
    { name: 'Linkvertise', fn: handleLinkvertise },
    { name: 'Sub2unlock', fn: handleSub2unlock },
    { name: 'Sfile', fn: handleSfile }
  ]

  for (const ep of endpoints) {
    try {
      const res = await ep.fn(m, targetUrl)
      if (res) return res
    } catch (_) {}
  }

  return m.reply(
    `Hmph! Tautan tidak dikenali atau tidak didukung! 😤💢\n\n` +
    `Pastikan tautan yang kamu masukkan berasal dari:\n` +
    `• Bicolink (*bicolink.com, bicosafe.com, bclnk.net*)\n` +
    `• Linkvertise (*linkvertise.com, link-to.net*)\n` +
    `• Sfile (*sfile.co, sfile.mobi*)\n` +
    `• Sub2unlock (*sub2unlock.me, sub4unlock.com*)`
  )
}


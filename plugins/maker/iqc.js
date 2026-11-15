// plugins/maker/iqc.js

// plugins/maker/iqc.js

async function uploadToCatbox(buffer, filename = 'image.png') {
  const fd = new FormData()
  fd.append('reqtype', 'fileupload')
  fd.append('fileToUpload', new Blob([buffer]), filename)
  const res = await fetch('https://catbox.moe/user/api.php', {
    method: 'POST',
    body: fd,
    signal: AbortSignal.timeout(20000)
  })
  if (!res.ok) throw new Error(`Catbox upload failed (${res.status})`)
  const url = await res.text()
  if (!url || !url.startsWith('http')) {
    throw new Error('Gagal mengunggah gambar.')
  }
  return url.trim()
}

export default {
  command: 'iqc',
  alias: ['iphoneqc', 'iosqc'],
  category: 'maker',
  description: 'Membuat gambar tangkapan layar chat WhatsApp bergaya iPhone iOS (mendukung reply pesan & gambar).',
  help: '[teks] | reply pesan / gambar',

  async execute(m, { sock, args }) {
    let rawText = args.join(' ').trim()
    let text = rawText
    let replySender = null
    let replyText = null
    let imageUrl = null

    // 1. Cek apakah ada media gambar langsung pada pesan m (kirim gambar dengan caption .iqc)
    if (m.isMedia && (m.mediaType === 'image' || m.type === 'image')) {
      try {
        const buffer = await m.download()
        if (buffer) {
          imageUrl = await uploadToCatbox(buffer)
        }
      } catch (err) {
        console.error('[IQC] Gagal download media m:', err)
      }
    }

    // 2. Cek apakah me-reply pesan
    if (m.quoted) {
      // Jika yang di-reply adalah media gambar / stiker
      if (m.quoted.isMedia && (m.quoted.mediaType === 'image' || m.quoted.type === 'image' || m.quoted.mediaType === 'sticker')) {
        try {
          const buffer = await m.quoted.download()
          if (buffer) {
            imageUrl = await uploadToCatbox(buffer)
          }
        } catch (err) {
          console.error('[IQC] Gagal download media quoted:', err)
        }
      }

      replySender = m.quoted.pushName || m.quoted.sender?.split('@')[0] || 'User'
      replyText = m.quoted.text?.trim() || m.quoted.body?.trim() || m.quoted.caption?.trim() || (m.quoted.isMedia ? '📷 Foto' : null)
    }

    // 3. Cek apakah ada URL gambar di argumen
    if (!imageUrl && text) {
      const urlMatch = text.match(/https?:\/\/[^\s]+\.(?:png|jpg|jpeg|webp|gif)/i)
      if (urlMatch) {
        imageUrl = urlMatch[0]
        text = text.replace(urlMatch[0], '').trim()
      }
    }

    if (!text && !imageUrl && !replyText) {
      return m.reply(
        `Hmph! Masukkan teks atau sertakan gambar yang ingin dijadikan iPhone Quote Chat, baka! 😤💢\n\n` +
        `• Teks langsung: \`${m.prefix}${m.command} Halo dari iPhone!\`\n` +
        `• Kirim gambar dengan caption: \`${m.prefix}${m.command} <teks opsional>\`\n` +
        `• Reply gambar seseorang: \`${m.prefix}${m.command} <teks opsional>\`\n` +
        `• Reply pesan teks seseorang: \`${m.prefix}${m.command} balasan kamu\``
      )
    }

    if (text.length > 500) {
      return m.reply('Teks maksimal 500 karakter ya! 😣💢')
    }

    try {
      const params = new URLSearchParams({ raw: 'true' })
      if (text) params.set('text', text)
      if (imageUrl) params.set('image', imageUrl)
      if (replySender && replyText) {
        params.set('reply_sender', replySender)
        params.set('reply_text', replyText)
      }

      const apiUrl = `https://api.arasbot.my.id/api/maker/iqc?${params.toString()}`
      const res = await fetch(apiUrl, {
        signal: AbortSignal.timeout(35000)
      })

      if (!res.ok) {
        throw new Error(`API error: ${res.status} ${res.statusText}`)
      }

      const imageBuffer = Buffer.from(await res.arrayBuffer())

      await sock.message.send(m.chat, {
        type: 'image',
        media: imageBuffer,
        caption: `📱 *iPhone Quote Chat (iOS)*\n\n_Dibuat dengan Arasbot Engine ✨_`
      }, { quote: m.raw })
    } catch (err) {
      console.error('[MAKER IQC ERROR]', err)
      return m.reply('Ugh... gagal membuat iPhone Quote Chat! Coba lagi beberapa saat lagi ya! 💥😣')
    }
  }
}


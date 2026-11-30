// plugins/download/tiktok.js

import { sendAlbum } from '../../lib/wrapper.js'

export default {
  command: 'tiktok',
  alias: ['tt', 'ttdl', 'vt', 'tiktokslide'],
  category: 'download',
  description: 'Mengunduh video TikTok tanpa watermark atau slide foto TikTok.',
  help: '<url_tiktok>',
  typing: true,

  async execute(m, { client, args }) {
    const rawInput = args[0]?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan video atau slide foto TikTok yang ingin diunduh, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://vt.tiktok.com/xxxx\``
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/tiktok?url=${encodeURIComponent(targetUrl)}&hd=1`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result) {
        throw new Error(data.message || 'Gagal mengekstrak konten TikTok.')
      }

      const { type, title, author, duration, download_links, images, music_info } = data.result

      // 1. KASUS SLIDE FOTO TIKTOK
      //   API kadang taruh gambar di `result.images`, kadang di `download_links.images`.
      //   Deteksi dari array itu juga, bukan cuma dari `type === 'photo'`.
      const imageSource = images ?? download_links?.images
      const slideImages = (Array.isArray(imageSource) ? imageSource : [])
        .map((item) => {
          if (typeof item === 'string') return item
          if (item && typeof item === 'object') {
            return item.url || item.src || item.image || item.uri || item.href || null
          }
          return null
        })
        .filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url))

      const videoUrl = download_links?.hd_nowatermark || download_links?.nowatermark || download_links?.watermark
      const slideType = /photo|image|slide|gambar/i.test(String(type || ''))
      const isSlide = slideImages.length > 0 && (slideType || !videoUrl)

      if (isSlide) {
        await m.reply(`📸 Menemukan *${slideImages.length} foto slide* TikTok. Mengirim sebagai album... Tunggu sebentar ya! ✨`)

        const caption =
          `🎵 *TIKTOK PHOTO SLIDE*\n\n` +
          `📌 *Judul:* ${title || '-'}\n` +
          `👤 *Pembuat:* ${author?.nickname || author?.unique_id || '-'}\n` +
          `🖼️ *Total Foto:* ${slideImages.length}\n\n` +
          `_Unduhan selesai! Baka! 😤✨_`

        // WhatsApp membatasi jumlah media per album, kirim per batch.
        const BATCH = 10
        let albumOk = false
        try {
          for (let start = 0; start < slideImages.length; start += BATCH) {
            const batch = slideImages.slice(start, start + BATCH)
            await sendAlbum(client, m.chat, batch, {
              caption: start === 0 ? caption : undefined,
              quote: start === 0 ? m.raw : undefined
            })
          }
          albumOk = true
        } catch (err) {
          console.error('[DOWNLOAD TIKTOK] album gagal, fallback kirim per foto:', err?.message || err)
        }

        // Fallback kalau pack album ditolak WA: kirim foto satu per satu.
        if (!albumOk) {
          for (let i = 0; i < slideImages.length; i++) {
            try {
              const imgRes = await fetch(slideImages[i], { signal: AbortSignal.timeout(20000) })
              const imgBuffer = Buffer.from(await imgRes.arrayBuffer())

              await client.message.send(m.chat, {
                type: 'image',
                media: imgBuffer,
                caption: i === 0 ? caption : undefined
              }, { quote: i === 0 ? m.raw : undefined })

              if (slideImages.length > 1) {
                await new Promise((r) => setTimeout(r, 500))
              }
            } catch (_) {}
          }
        }
        return
      }

      // 2. KASUS VIDEO TIKTOK NO-WATERMARK
      if (!videoUrl) {
        throw new Error('Link video unduhan tidak ditemukan dalam respon server.')
      }

      const caption =
        `🎬 *TIKTOK VIDEO DOWNLOADER*\n\n` +
        `📌 *Judul:* ${title || '-'}\n` +
        `👤 *Pembuat:* ${author?.nickname || author?.unique_id || '-'}\n` +
        `⏱️ *Durasi:* ${duration ? `${duration} detik` : '-'}\n` +
        `🎵 *Audio:* ${music_info?.title || '-'}\n\n` +
        `_Nih videonya udah aku unduhin, jangan lupa tonton sampai habis ya, baka! 😤✨_`

      // Ambil file video langsung sebagai buffer
      const videoRes = await fetch(videoUrl, { signal: AbortSignal.timeout(45000) })
      const contentLength = Number(videoRes.headers.get('content-length') || 0)

      if (contentLength > 65 * 1024 * 1024) {
        return m.reply(
          `${caption}\n\n` +
          `⚠️ *Ukuran video cukup besar (${(contentLength / (1024 * 1024)).toFixed(1)} MB)!*\n` +
          `Silakan unduh langsung melalui tautan berikut:\n👉 ${videoUrl}`
        )
      }

      const videoBuffer = Buffer.from(await videoRes.arrayBuffer())

      await client.message.send(m.chat, {
        type: 'video',
        media: videoBuffer,
        mimetype: 'video/mp4',
        caption
      }, { quote: m.raw })
    } catch (err) {
      console.error('[DOWNLOAD TIKTOK ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh konten TikTok! ${err.message || 'Coba periksa kembali URL kamu!'} 😣💢`)
    }
  }
}

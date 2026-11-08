// plugins/download/spotify.js

export default {
  command: 'spotify',
  alias: ['sp', 'spotidl', 'spotifydl'],
  category: 'download',
  description: 'Mengunduh lagu Spotify lengkap dengan metadata & cover art (bisa via URL atau judul lagu).',
  help: '<judul_lagu/url_spotify>',
  typing: true,

  async execute(m, { sock, args }) {
    const input = args.join(' ').trim() || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!input) {
      return m.reply(
        `Hmph! Masukkan judul lagu atau link Spotify yang ingin kamu unduh, baka! 😤💢\n\n` +
        `• Cari Judul: \`${m.prefix}${m.command} Sial Mahalini\`\n` +
        `• Lewat Link: \`${m.prefix}${m.command} https://open.spotify.com/track/xxxx\``
      )
    }

    try {
      const apiUrl = `https://api.arasbot.my.id/api/download/spotify?url=${encodeURIComponent(input)}`
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(35000) })
      const data = await res.json()

      if (!data.status || !data.result) {
        throw new Error(data.message || 'Lagu Spotify tidak ditemukan.')
      }

      const { title, artist, album, thumbnail, download_audio } = data.result

      if (!download_audio) {
        throw new Error('Link audio Spotify tidak tersedia saat ini.')
      }

      const caption =
        `🎧 *SPOTIFY MUSIC DOWNLOADER*\n\n` +
        `🎵 *Judul:* ${title || '-'}\n` +
        `👤 *Artis:* ${artist || '-'}\n` +
        `💿 *Album:* ${album || '-'}\n\n` +
        `_Sedang mengirim file audio Spotify... Dengarkan baik-baik ya, baka! 😤💚_`

      if (thumbnail) {
        try {
          const thumbRes = await fetch(thumbnail, { signal: AbortSignal.timeout(15000) })
          const thumbBuffer = Buffer.from(await thumbRes.arrayBuffer())
          await sock.message.send(m.chat, {
            type: 'image',
            media: thumbBuffer,
            caption
          }, { quote: m.raw })
        } catch (_) {
          await m.reply(caption)
        }
      } else {
        await m.reply(caption)
      }

      // Download audio buffer
      const audioRes = await fetch(download_audio, { signal: AbortSignal.timeout(60000) })
      const audioBuffer = Buffer.from(await audioRes.arrayBuffer())

      return sock.message.send(m.chat, {
        type: 'audio',
        media: audioBuffer,
        mimetype: 'audio/mp4',
        ptt: false
      }, { quote: m.raw })
    } catch (err) {
      console.error('[DOWNLOAD SPOTIFY ERROR]', err)
      return m.reply(`Ugh... Gagal mengunduh lagu Spotify! ${err.message || 'Coba periksa kembali judul atau URL kamu!'} 😣💢`)
    }
  }
}

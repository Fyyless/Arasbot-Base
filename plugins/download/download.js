// plugins/download/download.js

const TIKTOK_REGEX = /(?:tiktok\.com|douyin\.com)/i
const IG_REGEX = /(?:instagram\.com)/i
const YT_REGEX = /(?:youtube\.com|youtu\.be)/i
const SPOTIFY_REGEX = /(?:spotify\.com)/i
const FB_REGEX = /(?:facebook\.com|fb\.watch)/i
const X_REGEX = /(?:twitter\.com|x\.com)/i
const PINTEREST_REGEX = /(?:pinterest\.com|pin\.it)/i
const THREADS_REGEX = /(?:threads\.(?:net|com))/i
const MEDIAFIRE_REGEX = /(?:mediafire\.com)/i
const GDRIVE_REGEX = /(?:drive\.google\.com)/i
const TERABOX_REGEX = /(?:terabox\.com|teraboxapp\.com|1024tera\.com|freeterabox\.com)/i

export default {
  command: 'download',
  alias: ['dl', 'unduh'],
  category: 'download',
  description: 'Smart downloader otomatis mendeteksi platform media (TikTok, IG, YouTube, Spotify, FB, X, dll).',
  help: '<url_media>',
  typing: true,

  async execute(m, { sock, args }) {
    const rawInput = args[0] || m.quoted?.text?.trim() || m.quoted?.body?.trim()

    if (!rawInput) {
      return m.reply(
        `Hmph! Masukkan tautan media yang ingin kamu unduh, baka! 😤💢\n\n` +
        `• Contoh: \`${m.prefix}${m.command} https://vt.tiktok.com/xxxx\`\n` +
        `• Atau reply pesan yang berisi tautan dengan \`${m.prefix}${m.command}\`\n\n` +
        `*Platform yang Didukung:*\n` +
        `• TikTok (*Video No-WM & Slide Foto*)\n` +
        `• Instagram (*Reels, Post, Story*)\n` +
        `• YouTube (*Video & MP3 Audio*)\n` +
        `• Spotify (*Lagu & Musik*)\n` +
        `• Facebook (*Video HD/SD*)\n` +
        `• X / Twitter (*Video & Foto*)\n` +
        `• Pinterest (*Video & Gambar Pin*)\n` +
        `• Threads (*Video & Foto*)\n` +
        `• Mediafire & Google Drive & TeraBox`
      )
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i)
    const targetUrl = urlMatch ? urlMatch[0] : (rawInput.startsWith('http') ? rawInput : `https://${rawInput}`)

    // 1. TikTok
    if (TIKTOK_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('tiktok')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 2. Instagram
    if (IG_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('instagram')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 3. YouTube
    if (YT_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('youtube')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 4. Spotify
    if (SPOTIFY_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('spotify')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 5. Facebook
    if (FB_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('facebook')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 6. X / Twitter
    if (X_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('x')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 7. Pinterest
    if (PINTEREST_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('pinterestdl')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 8. Threads
    if (THREADS_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('threads')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 9. Mediafire
    if (MEDIAFIRE_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('mediafire')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 10. Google Drive
    if (GDRIVE_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('gdrive')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    // 11. TeraBox
    if (TERABOX_REGEX.test(targetUrl)) {
      const plugin = global.plugins?.get('terabox')
      if (plugin) return plugin.execute(m, { sock, args: [targetUrl] })
    }

    return m.reply(
      `Hmph! Tautan tidak dikenali atau belum didukung! 😤💢\n\n` +
      `Gunakan perintah downloader spesifik seperti:\n` +
      `• \`${m.prefix}tiktok\` | \`${m.prefix}ig\` | \`${m.prefix}yt\` | \`${m.prefix}spotify\`\n` +
      `• \`${m.prefix}fb\` | \`${m.prefix}x\` | \`${m.prefix}pinterestdl\` | \`${m.prefix}mediafire\``
    )
  }
}

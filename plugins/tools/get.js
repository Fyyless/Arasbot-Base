// plugins/tools/get.js

import { performance } from 'node:perf_hooks'
import dns from 'node:dns'
import dnsPromises from 'node:dns/promises'
import net from 'node:net'
import { Agent, fetch as undiciFetch } from 'undici'
import { fileTypeFromBuffer } from 'file-type'
import { formatBytes } from '../../lib/utils.js'

// DNS Resolver: Cloudflare (1.1.1.1, 1.0.0.1) & Google (8.8.8.8, 8.8.4.4)
const dnsCache = new Map()
const DNS_CACHE_TTL_MS = 10 * 60 * 1000 // Cache 10 menit
const MAX_DNS_CACHE_SIZE = 150

function setDnsCache(hostname, ips, timestamp) {
  if (dnsCache.size >= MAX_DNS_CACHE_SIZE) {
    dnsCache.delete(dnsCache.keys().next().value)
  }
  dnsCache.set(hostname, { ips, timestamp })
}

const customResolver = new dnsPromises.Resolver()
customResolver.setServers([
  '1.1.1.1', // Cloudflare Primary
  '1.0.0.1', // Cloudflare Secondary
  '8.8.8.8', // Google Primary
  '8.8.4.4'  // Google Secondary
])

/**
 * DNS-over-HTTPS (DoH) Fallback jika port 53 UDP diblokir/dihijack oleh ISP (Internet Positif / DPI)
 */
async function resolveViaDoH(hostname) {
  // 1. Cloudflare DoH (1.1.1.1)
  try {
    const res = await globalThis.fetch(`https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`, {
      headers: { 'accept': 'application/dns-json' },
      signal: AbortSignal.timeout(3000)
    })
    if (res.ok) {
      const data = await res.json()
      const ips = data.Answer?.filter(a => a.type === 1).map(a => a.data)
      if (ips && ips.length) return ips
    }
  } catch {}

  // 2. Google DoH (dns.google)
  try {
    const res = await globalThis.fetch(`https://dns.google/resolve?name=${encodeURIComponent(hostname)}&type=A`, {
      headers: { 'accept': 'application/dns-json' },
      signal: AbortSignal.timeout(3000)
    })
    if (res.ok) {
      const data = await res.json()
      const ips = data.Answer?.filter(a => a.type === 1).map(a => a.data)
      if (ips && ips.length) return ips
    }
  } catch {}

  return null
}

/**
 * Resolver Hostname Multi-Tier (Cache -> UDP Cloudflare/Google -> DoH -> System)
 */
async function resolveHostname(hostname) {
  if (net.isIP(hostname)) return [hostname]

  const now = Date.now()
  const cached = dnsCache.get(hostname)
  if (cached && now - cached.timestamp < DNS_CACHE_TTL_MS) {
    return cached.ips
  }

  // 1. Coba UDP Resolver (Cloudflare & Google)
  try {
    const ips = await customResolver.resolve4(hostname)
    if (ips && ips.length) {
      setDnsCache(hostname, ips, now)
      return ips
    }
  } catch {}

  // 2. Fallback ke DoH (Bypass DPI & ISP Port 53 Hijack)
  try {
    const ips = await resolveViaDoH(hostname)
    if (ips && ips.length) {
      setDnsCache(hostname, ips, now)
      return ips
    }
  } catch {}

  return null
}

/**
 * Custom Lookup Function untuk Undici Agent (Anti-Block)
 */
function customDnsLookup(hostname, options, callback) {
  if (typeof options === 'function') {
    callback = options
    options = {}
  }

  const isIp = net.isIP(hostname)
  if (isIp) {
    if (options?.all) {
      return callback(null, [{ address: hostname, family: isIp }])
    }
    return callback(null, hostname, isIp)
  }

  resolveHostname(hostname)
    .then(ips => {
      if (ips && ips.length) {
        if (options?.all) {
          callback(null, ips.map(ip => ({ address: ip, family: 4 })))
        } else {
          callback(null, ips[0], 4)
        }
      } else {
        dns.lookup(hostname, options, callback)
      }
    })
    .catch(() => {
      dns.lookup(hostname, options, callback)
    })
}

// Undici Dispatcher dengan Custom DNS Anti-Block
const secureDispatcher = new Agent({
  connect: {
    lookup: customDnsLookup
  },
  pipelining: 0
})

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
]

function randomUA() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)]
}

// Mapping domain target ke header Referer otomatis (Bypass Hotlink & Cloudflare WAF)
const KNOWN_REFERER_MAP = [
  { pattern: /freepureforce\.site|pureforce/i, referer: 'https://sadie-shop.site/' },
  { pattern: /sadie-shop\.site/i, referer: 'https://sadie-shop.site/' },
  { pattern: /i\.pximg\.net|pximg\.net/i, referer: 'https://www.pixiv.net/' },
  { pattern: /bilibili|bilivideo/i, referer: 'https://www.bilibili.tv/' },
  { pattern: /tiktokcdn\.com/i, referer: 'https://www.tiktok.com/' },
  { pattern: /douyincdn\.com/i, referer: 'https://www.douyin.com/' },
  { pattern: /twimg\.com/i, referer: 'https://x.com/' },
  { pattern: /fbcdn\.net/i, referer: 'https://www.facebook.com/' },
  { pattern: /cdninstagram\.com/i, referer: 'https://www.instagram.com/' },
  { pattern: /nhentai\.net/i, referer: 'https://nhentai.net/' },
  { pattern: /hitomi\.la/i, referer: 'https://hitomi.la/' },
  { pattern: /mangadex\.org/i, referer: 'https://mangadex.org/' },
  { pattern: /komikcast/i, referer: 'https://komikcast.bz/' },
  { pattern: /otakudesu/i, referer: 'https://otakudesu.cloud/' },
  { pattern: /samehadaku/i, referer: 'https://samehadaku.email/' }
]

const STREAM_FALLBACK_REFERERS = [
  'https://sadie-shop.site/',
  'https://njav.tv/',
  'https://missav.ws/'
]

function getAutoReferer(url, customReferer = '') {
  if (customReferer) return { referer: customReferer, isAuto: false }

  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname.toLowerCase()

    for (const item of KNOWN_REFERER_MAP) {
      if (item.pattern.test(hostname)) {
        return { referer: item.referer, isAuto: true }
      }
    }

    return { referer: `${parsed.protocol}//${parsed.hostname}/`, isAuto: false }
  } catch {
    return { referer: '', isAuto: false }
  }
}

function buildHeaders(url, referer = '') {
  try {
    const parsed = new URL(url)
    const effectiveReferer = referer || `${parsed.protocol}//${parsed.hostname}/`
    return {
      'User-Agent': randomUA(),
      'Accept': '*/*',
      'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
      'Referer': effectiveReferer
    }
  } catch {
    return { 'User-Agent': randomUA(), 'Accept': '*/*', ...(referer ? { 'Referer': referer } : {}) }
  }
}

const EXT_MAP = {
  m3u8: { mime: 'application/vnd.apple.mpegurl' },
  ts: { mime: 'video/mp2t' },
  jpg: { mime: 'image/jpeg' }, jpeg: { mime: 'image/jpeg' },
  png: { mime: 'image/png' }, gif: { mime: 'image/gif' },
  webp: { mime: 'image/webp' }, bmp: { mime: 'image/bmp' },
  svg: { mime: 'image/svg+xml' }, ico: { mime: 'image/x-icon' },
  mp3: { mime: 'audio/mpeg' }, m4a: { mime: 'audio/mp4' },
  ogg: { mime: 'audio/ogg' }, flac: { mime: 'audio/flac' },
  wav: { mime: 'audio/wav' }, aac: { mime: 'audio/aac' },
  mp4: { mime: 'video/mp4' }, webm: { mime: 'video/webm' },
  mkv: { mime: 'video/x-matroska' }, avi: { mime: 'video/x-msvideo' },
  mov: { mime: 'video/quicktime' },
  pdf: { mime: 'application/pdf' },
  zip: { mime: 'application/zip' }, rar: { mime: 'application/x-rar-compressed' },
  gz: { mime: 'application/gzip' }, tar: { mime: 'application/x-tar' },
  apk: { mime: 'application/vnd.android.package-archive' },
  exe: { mime: 'application/x-msdownload' },
  txt: { mime: 'text/plain' }, html: { mime: 'text/html' },
  css: { mime: 'text/css' }, csv: { mime: 'text/csv' },
  json: { mime: 'application/json' }, js: { mime: 'application/javascript' },
  xml: { mime: 'application/xml' }
}

const MIME_LABEL = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: 'docx', label: 'Word' },
  'application/msword': { ext: 'doc', label: 'Word' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: 'xlsx', label: 'Excel' },
  'application/vnd.ms-excel': { ext: 'xls', label: 'Excel' },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { ext: 'pptx', label: 'PowerPoint' },
  'application/vnd.ms-powerpoint': { ext: 'ppt', label: 'PowerPoint' },
  'application/pdf': { ext: 'pdf', label: 'PDF' },
  'application/zip': { ext: 'zip', label: 'ZIP' },
  'application/x-rar-compressed': { ext: 'rar', label: 'RAR' },
  'application/gzip': { ext: 'gz', label: 'GZIP' },
  'application/vnd.android.package-archive': { ext: 'apk', label: 'APK' },
  'application/x-msdownload': { ext: 'exe', label: 'EXE' },
  'text/plain': { ext: 'txt', label: 'Text' },
  'text/csv': { ext: 'csv', label: 'CSV' },
  'application/json': { ext: 'json', label: 'JSON' },
  'application/javascript': { ext: 'js', label: 'JavaScript' },
  'text/html': { ext: 'html', label: 'HTML' },
  'application/vnd.apple.mpegurl': { ext: 'm3u8', label: 'HLS Playlist' },
  'application/x-mpegurl': { ext: 'm3u8', label: 'HLS Playlist' },
  'video/mp2t': { ext: 'ts', label: 'MPEG-TS' }
}

function detectFromZipContent(buf) {
  try {
    const content = buf.toString('binary')
    if (content.includes('word/')) return { ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
    if (content.includes('xl/')) return { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
    if (content.includes('ppt/')) return { ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }
    if (content.includes('AndroidManifest.xml')) return { ext: 'apk', mime: 'application/vnd.android.package-archive' }
  } catch {}
  return { ext: 'zip', mime: 'application/zip' }
}

function detectFromUrl(url) {
  try {
    const pathname = new URL(url).pathname
    const ext = pathname.split('.').pop().toLowerCase().split('?')[0]
    if (EXT_MAP[ext]) return { ext, mime: EXT_MAP[ext].mime }
  } catch {}
  return null
}

async function resolveFileInfo(buffer, url, contentType) {
  const magic = await fileTypeFromBuffer(buffer)
  if (magic) {
    if (magic.ext === 'zip') return detectFromZipContent(buffer)
    return magic
  }
  const ct = contentType?.split(';')[0]?.trim() || ''
  if (MIME_LABEL[ct]) return { ext: MIME_LABEL[ct].ext, mime: ct }
  if (ct) return { ext: ct.split('/')[1] || 'bin', mime: ct }
  const fromUrl = detectFromUrl(url)
  if (fromUrl) return fromUrl
  return { ext: 'bin', mime: 'application/octet-stream' }
}

const FETCH_TIMEOUT_MS = 45000 // 45 detik batas toleransi koneksi & download
const MAX_FILE_SIZE = 100 * 1024 * 1024 // 100 MB batas ukuran WhatsApp

async function fetchWithFallback(url, attempt = 1, customReferer = '') {
  const { referer: initialReferer, isAuto } = getAutoReferer(url, customReferer)
  const activeReferer = initialReferer

  const headersList = [
    buildHeaders(url, activeReferer),
    { 'User-Agent': randomUA(), 'Accept': '*/*', ...(activeReferer ? { 'Referer': activeReferer } : {}) },
    { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Accept': '*/*', ...(activeReferer ? { 'Referer': activeReferer } : {}) }
  ]

  const headers = headersList[attempt - 1]
  if (!headers) return null

  try {
    const response = await undiciFetch(url, {
      dispatcher: secureDispatcher,
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })

    // Jika 403 Forbidden dan URL adalah streaming/m3u8, coba otomatis referer streaming cadangan
    if (response.status === 403 && !customReferer && (/\.m3u8/i.test(url) || /pureforce|stream/i.test(url))) {
      for (const fallbackRef of STREAM_FALLBACK_REFERERS) {
        if (fallbackRef === activeReferer) continue
        try {
          const retryRes = await undiciFetch(url, {
            dispatcher: secureDispatcher,
            headers: buildHeaders(url, fallbackRef),
            redirect: 'follow',
            signal: AbortSignal.timeout(15000)
          })
          if (retryRes.ok) {
            const contentType = retryRes.headers.get('content-type') || ''
            const arrayBuf = await retryRes.arrayBuffer()
            const buffer = Buffer.from(arrayBuf)
            return {
              status: retryRes.status,
              statusText: retryRes.statusText,
              contentType,
              buffer,
              finalUrl: retryRes.url || url,
              attempt,
              usedReferer: fallbackRef,
              isAutoReferer: true
            }
          }
        } catch {}
      }
    }

    if (!response.ok && [401, 403, 406, 429].includes(response.status) && attempt < headersList.length) {
      await new Promise(r => setTimeout(r, 600 * attempt))
      return fetchWithFallback(url, attempt + 1, customReferer)
    }

    if (!response.ok) {
      const isCf = response.headers.get('server')?.toLowerCase().includes('cloudflare') || response.headers.has('cf-ray')
      if (response.status === 403 && isCf) {
        throw new Error('Akses ditolak (HTTP 403 Forbidden)! Website ini dilindungi oleh Cloudflare Bot Protection (Captcha/Turnstile) sehingga tidak bisa diambil langsung oleh bot, baka!')
      }
      if (response.status === 403) {
        throw new Error('Akses ditolak (HTTP 403 Forbidden)! Server website melarang bot untuk mengunduh resource ini.')
      }
      if (response.status === 401) {
        throw new Error('Autentikasi diperlukan (HTTP 401 Unauthorized)! Resource ini memerlukan login atau API token.')
      }
      if (response.status === 404) {
        throw new Error('File tidak ditemukan (HTTP 404 Not Found)! Link mungkin sudah kadaluarsa atau salah URL.')
      }
      throw new Error(`Server merespon dengan status error HTTP ${response.status} (${response.statusText || 'Error'})!`)
    }

    const contentLength = parseInt(response.headers.get('content-length') || '0', 10)
    if (contentLength > MAX_FILE_SIZE) {
      throw new Error(`Ukuran file terlalu besar (${formatBytes(contentLength)} > 100MB)! WhatsApp nggak bakal sanggup kirim file segede ini, baka!`)
    }

    const contentType = response.headers.get('content-type') || ''
    const arrayBuf = await response.arrayBuffer()
    const buffer = Buffer.from(arrayBuf)

    if (buffer.length > MAX_FILE_SIZE) {
      throw new Error(`Ukuran data melebihi batas 100MB (${formatBytes(buffer.length)})!`)
    }

    return {
      status: response.status,
      statusText: response.statusText,
      contentType,
      buffer,
      finalUrl: response.url || url,
      attempt,
      usedReferer: activeReferer,
      isAutoReferer: isAuto
    }
  } catch (err) {
    const isTimeout = err.name === 'TimeoutError' || err.name === 'AbortError' || err.cause?.name === 'TimeoutError' || err.message?.toLowerCase().includes('timeout') || err.cause?.message?.toLowerCase().includes('timeout')
    const errCode = err.code || err.cause?.code
    const isDnsOrOffline = ['ENOTFOUND', 'ECONNREFUSED', 'EHOSTUNREACH', 'ETIMEDOUT'].includes(errCode)

    // Jangan lakukan retry berulang jika server timeout atau domain mati
    if (!isTimeout && !isDnsOrOffline && attempt < headersList.length) {
      await new Promise(r => setTimeout(r, 600 * attempt))
      return fetchWithFallback(url, attempt + 1, customReferer)
    }
    throw err
  }
}

async function sendAsFile(client, m, buffer, fileName, mimetype, caption) {
  return client.message.send(m.chat, {
    type: 'document',
    media: buffer,
    mimetype,
    fileName,

    
    caption
  }, { quote: m.raw })
}

export default {
  command: 'get',
  alias: ['fetch'],
  category: 'tools',
  description: `> Mengambil data atau media dari URL secara langsung. Mendukung custom header Referer, DNS Anti-Block (Cloudflare & Google DoH), gambar, video, audio, m3u8 playlist, teks/JSON, dan dokumen.

*Keterangan Format:*
• \`<url>\` = URL target yang valid (http/https).
• \`--ref <url>\` / \`| <url>\` = Custom header Referer (opsional, untuk bypass Cloudflare hotlink).
• Atau reply pesan yang berisi link URL.

contoh penggunaan:
> \`.get https://example.com/api/data\`
> \`.get https://example.com/video.m3u8 --ref https://sadie-shop.site/\`
> \`.fetch https://example.com/video.m3u8 | https://sadie-shop.site/\``,
  help: '<url> [--ref <referer>]',
  typing: true,
  wait: true,

  async execute(m, { client, args }) {
    const fullText = args.join(' ').trim()
    let customReferer = ''

    // 1. Ekstrak custom referer via flag --ref, --referer, atau -r
    const refMatch = fullText.match(/(?:--ref|--referer|-r)\s+([^\s]+)/i)
    if (refMatch) {
      customReferer = refMatch[1].trim().replace(/[),.;!?]+$/, '')
    } else if (fullText.includes('|')) {
      // 2. Format separator pipe: <url> | <referer>
      const parts = fullText.split('|').map(p => p.trim())
      if (parts.length >= 2 && /^https?:\/\//i.test(parts[1])) {
        customReferer = parts[1].replace(/[),.;!?]+$/, '')
      }
    }

    // Ambil URL target utama
    let url = ''
    if (fullText.includes('|')) {
      const firstPart = fullText.split('|')[0].trim()
      const match = firstPart.match(/https?:\/\/[^\s<>"']+/i)
      if (match) url = match[0]
    }

    if (!url) {
      const allUrls = fullText.match(/https?:\/\/[^\s<>"']+/gi) || []
      const filtered = allUrls.filter(u => u !== customReferer)
      if (filtered.length) {
        url = filtered[0]
      }
    }

    if (!url && m.quoted?.text) {
      const urls = m.quoted.text.match(/https?:\/\/[^\s<>"']+/gi)
      if (urls) url = urls[0]
    }

    if (url) {
      url = url.trim().replace(/[),.;!?]+$/, '')
    }

    if (!url) {
      return m.reply(
        `B-Baka! Masukkan URL yang valid dong! 💢😤\n\n` +
        `*Contoh:* \`${m.prefix}${m.command} https://api.agify.io?name=rafly\`\n` +
        `*Contoh dengan Referer:* \`${m.prefix}${m.command} https://site.com/video.m3u8 --ref https://ref.com/\`\n` +
        `*Atau reply pesan yang ada link-nya!*`
      )
    }

    try {
      const parsed = new URL(url)
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid protocol')
      url = parsed.href
    } catch {
      return m.reply('B-Baka! Masukkan URL dengan protokol HTTP atau HTTPS yang bener dong! 💢😤')
    }

    const startTime = performance.now()

    try {
      const result = await fetchWithFallback(url, 1, customReferer)

      if (!result) {
        return m.reply('Ugh... semua percobaan gagal! Server itu nggak mau ngasih datanya ke kita! 💥😣')
      }

      const { buffer, contentType, finalUrl, attempt, usedReferer, isAutoReferer } = result
      const duration = ((performance.now() - startTime) / 1000).toFixed(2)
      const { ext, mime } = await resolveFileInfo(buffer, finalUrl, contentType)
      const tryLabel = attempt > 1 ? ` _(percobaan ke-${attempt})_` : ''
      const sizeLabel = formatBytes(buffer.length)

      let refInfo = ''
      if (customReferer) {
        refInfo = `\n• Referer: \`${customReferer}\` _(Manual)_`
      } else if (isAutoReferer && usedReferer) {
        refInfo = `\n• Referer: \`${usedReferer}\` _(Auto-Detect)_`
      }

      const caption =
        `📦 *RESOURCE FETCHER*\n` +
        `• Source: \`${new URL(finalUrl).hostname}\`${refInfo}\n` +
        `• DNS: \`Cloudflare & Google (Anti-Block)\`\n` +
        `• Ukuran: \`${sizeLabel}\`\n` +
        `• Tipe MIME: \`${mime}\`\n` +
        `• Durasi: \`${duration}s\`${tryLabel}\n\n` +
        `_Hmph! Nih datanya udah aku ambilin, jangan dipikir aku lakuin ini buat kamu ya, baka! 😤✨_`

      // 1. Gambar
      if (/^image\/(?!webp$)/.test(mime)) {
        return client.message.send(m.chat, {
          type: 'image',
          media: buffer,
          mimetype: mime,
          caption
        }, { quote: m.raw })
      }

      // 2. Stiker WebP
      if (mime === 'image/webp') {
        return client.message.send(m.chat, {
          type: 'sticker',
          media: buffer
        }, { quote: m.raw })
      }

      // 3. Video
      if (/^video\/(?!mp2t$)/.test(mime)) {
        return client.message.send(m.chat, {
          type: 'video',
          media: buffer,
          mimetype: mime,
          caption
        }, { quote: m.raw })
      }

      // 4. Audio
      if (/^audio/.test(mime)) {
        return client.message.send(m.chat, {
          type: 'audio',
          media: buffer,
          mimetype: mime,
          ptt: false
        }, { quote: m.raw })
      }

      // 5. Teks, JSON, & M3U8 Playlist
      if (/^(text\/|application\/(json|javascript|xml|vnd\.apple\.mpegurl|x-mpegurl))/.test(mime) || ext === 'm3u8') {
        let textContent = buffer.toString('utf-8')

        // Jika JSON, rapikan formatnya agar enak dibaca
        if (/json/i.test(mime)) {
          try {
            textContent = JSON.stringify(JSON.parse(textContent), null, 2)
          } catch {}
        }

        const isM3u8 = /mpegurl/i.test(mime) || ext === 'm3u8'
        const codeLang = isM3u8 ? '' : (/json/i.test(mime) ? 'json' : '')
        const fullMessage = `${caption}\n\`\`\`${codeLang}\n${textContent}\n\`\`\``
        if (fullMessage.length > 3500) {
          return sendAsFile(client, m, buffer, `result.${ext || (isM3u8 ? 'm3u8' : 'txt')}`, mime, caption)
        }
        return m.reply(fullMessage)
      }

      // 6. Dokumen / File Lainnya (PDF, ZIP, APK, dll)
      const pathname = new URL(finalUrl).pathname
      const rawFilename = pathname.split('/').pop()?.split('?')[0] || `file_${Date.now()}.${ext}`
      return sendAsFile(client, m, buffer, rawFilename, mime, caption)

    } catch (err) {
      console.error('[get.js] Error fetch:', err)

      const isTimeout = err.name === 'TimeoutError' || err.name === 'AbortError' || err.cause?.name === 'TimeoutError' || err.message?.toLowerCase().includes('timeout') || err.cause?.message?.toLowerCase().includes('timeout')
      const errCode = err.code || err.cause?.code
      let reasonText = `*Pesan:* ${err.cause?.message || err.message}`

      if (isTimeout) {
        reasonText =
          `⏳ *Koneksi Timeout (Batas ${FETCH_TIMEOUT_MS / 1000}s)*\n` +
          `• Server target lambat banget atau nggak merespons sama sekali.\n` +
          `• Website mungkin lagi down, butuh login, atau memblokir koneksi dari IP bot.`
      } else if (errCode === 'ENOTFOUND') {
        reasonText = `❌ *Domain Tidak Ditemukan (ENOTFOUND)*\n• DNS (Cloudflare & Google) gagal menemukan domain tersebut. Cek lagi penulisan URL-nya ya!`
      } else if (errCode === 'ECONNREFUSED') {
        reasonText = `❌ *Koneksi Ditolak (ECONNREFUSED)*\n• Server target sedang offline atau port yang dituju tertutup.`
      }

      return m.reply(
        `Ugh... gagal mengambil data dari URL itu! 💥😣\n\n` +
        `${reasonText}\n\n` +
        `_B-Bukan salahku ya kalau server website-nya yang ngadat! Baka! 😤💢_`
      )
    }
  }
}

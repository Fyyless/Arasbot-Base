// plugins/tools/sitecheck.js

import dns from 'node:dns/promises'
import tls from 'node:tls'
import { performance } from 'node:perf_hooks'
import { formatBytes } from '../../lib/utils.js'

/**
 * Normalisasi URL masukan user
 */
function normalizeUrl(input) {
  if (!input) return null
  let clean = input.trim()
  if (!/^https?:\/\//i.test(clean)) {
    clean = `https://${clean}`
  }
  try {
    const parsed = new URL(clean)
    if (!['http:', 'https:'].includes(parsed.protocol)) return null
    return parsed.href
  } catch {
    return null
  }
}

/**
 * Mengekstrak title dari dokumen HTML
 */
function extractTitle(html) {
  if (!html || typeof html !== 'string') return '-'
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i)
  if (!match) return '-'
  return match[1].replace(/\s+/g, ' ').trim() || '-'
}

/**
 * Mengambil informasi sertifikat SSL (HTTPS)
 */
async function getSslInfo(hostname) {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), 4000)
    try {
      const socket = tls.connect(
        { host: hostname, port: 443, servername: hostname, timeout: 4000 },
        () => {
          clearTimeout(timeout)
          const cert = socket.getPeerCertificate()
          const protocol = socket.getProtocol()
          socket.end()

          if (!cert || !cert.valid_to) return resolve(null)
          const daysRemaining = Math.ceil(
            (new Date(cert.valid_to).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
          )
          const validDate = new Date(cert.valid_to).toLocaleDateString('id-ID', {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
          })

          resolve({
            issuer: cert.issuer?.O || cert.issuer?.CN || 'Unknown CA',
            validTo: validDate,
            daysRemaining,
            protocol: protocol || 'TLS'
          })
        }
      )

      socket.on('error', () => {
        clearTimeout(timeout)
        resolve(null)
      })
      socket.on('timeout', () => {
        clearTimeout(timeout)
        socket.destroy()
        resolve(null)
      })
    } catch {
      clearTimeout(timeout)
      resolve(null)
    }
  })
}

/**
 * Label status HTTP
 */
function getStatusLabel(status) {
  const map = {
    200: '🟢 200 OK (Online & Sehat)',
    201: '🟢 201 Created',
    204: '🟢 204 No Content',
    301: '🟡 301 Moved Permanently (Redirect)',
    302: '🟡 302 Found (Temporary Redirect)',
    307: '🟡 307 Temporary Redirect',
    308: '🟡 308 Permanent Redirect',
    400: '🔴 400 Bad Request',
    401: '🔒 401 Unauthorized (Perlu Autentikasi)',
    403: '🛡️ 403 Forbidden (Akses Ditolak / Proteksi Cloudflare)',
    404: '⚪ 404 Not Found (Halaman Tidak Ditemukan)',
    429: '⏳ 429 Too Many Requests (Rate Limit)',
    500: '💥 500 Internal Server Error (Server Rusak)',
    502: '💥 502 Bad Gateway (Upstream Server Mati)',
    503: '🛠️ 503 Service Unavailable (Maintenance / Overload)',
    504: '⏳ 504 Gateway Timeout (Upstream Lambat)',
    520: '💥 520 Web Server Unknown Error (Cloudflare)',
    521: '💥 521 Web Server Down (Cloudflare)',
    522: '⏳ 522 Connection Timed Out (Cloudflare)',
    523: '💥 523 Origin Is Unreachable (Cloudflare)',
    524: '⏳ 524 A Timeout Occurred (Cloudflare)'
  }
  return map[status] || `${status >= 500 ? '💥' : status >= 400 ? '🔴' : '🟡'} ${status}`
}

export default {
  command: 'sitecheck',
  alias: ['checksite', 'webcheck', 'checkweb', 'pingweb'],
  category: 'tools',
  description: `> Memeriksa status kesehatan, respon, SSL, DNS IP, dan keamanan sebuah website.

*Keterangan Format:*
• \`<url/domain>\` = URL atau nama domain (contoh: google.com, https://github.com).
• Atau reply pesan yang berisi link website.

contoh penggunaan:
> \`.sitecheck google.com\`
> \`.sitecheck https://github.com\``,
  help: '<url/domain>',
  typing: true,

  async execute(m, { args }) {
    // 1. Ekstrak input URL dari argumen atau reply
    let rawInput = args.join(' ').trim()
    if (!rawInput && m.quoted?.text) {
      const match = m.quoted.text.match(/https?:\/\/[^\s<>"']+/i) || m.quoted.text.match(/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}[^\s<>"']*/i)
      if (match) rawInput = match[0]
    }

    if (!rawInput) {
      return m.reply(
        `B-Baka! Masukkan URL atau nama domain website yang mau kamu cek dong! 💢😤\n\n` +
        `*Contoh:* \`${m.prefix}${m.command} google.com\`\n` +
        `*Atau:* \`${m.prefix}${m.command} https://github.com\``
      )
    }

    const targetUrl = normalizeUrl(rawInput)
    if (!targetUrl) {
      return m.reply(
        `B-Baka! Format URL "${rawInput}" nggak valid tahu! 💢😤\n` +
        `Pastikan domainnya bener (contoh: \`google.com\` atau \`https://example.com\`).`
      )
    }

    const parsed = new URL(targetUrl)
    const hostname = parsed.hostname

    // 2. Resolve DNS (IPv4 / IPv6)
    let ipAddress = '-'
    try {
      const lookup = await dns.lookup(hostname)
      ipAddress = lookup?.address || '-'
    } catch (dnsErr) {
      if (dnsErr?.code === 'ENOTFOUND') {
        return m.reply(
          `🌐 *HASIL DIAGNOSA WEBSITE*\n` +
          `• Target Host: \`${hostname}\`\n\n` +
          `❌ *Status: DOMAIN TIDAK DITEMUKAN (ENOTFOUND)*\n` +
          `• Diagnosa: Domain ini tidak terdaftar atau DNS tidak mengarah ke server manapun.\n\n` +
          `_Tuh kan, website-nya aja nggak ada! Jangan ngasal masukin domain dong, baka! 😤💥_`
        )
      }
    }

    // 3. Test HTTP & Latensi
    const startTime = performance.now()
    let response = null
    let responseError = null
    let responseBody = ''

    try {
      response = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Arasbot/1.0',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(10000)
      })

      // Ambil sebagian response text untuk inspect title
      const buffer = Buffer.from(await response.arrayBuffer())
      responseBody = buffer.slice(0, 100000).toString('utf-8')
    } catch (err) {
      responseError = err
    }

    const latency = Math.round(performance.now() - startTime)

    // Jika terjadi Network Error (Server Down / Timeout)
    if (responseError || !response) {
      const errName = responseError?.name || ''
      const errMsg = responseError?.message || 'Koneksi gagal'
      const isTimeout = errName === 'TimeoutError' || errMsg.toLowerCase().includes('timeout')

      return m.reply(
        `🌐 *HASIL DIAGNOSA WEBSITE*\n` +
        `• Target: ${targetUrl}\n` +
        `• Hostname: \`${hostname}\`\n` +
        `• IP Server: \`${ipAddress}\`\n\n` +
        `💥 *Status: OFFLINE / GAGAL DIAKSES*\n` +
        `• Kendala: ${isTimeout ? '⏳ Request Timeout (> 10 detik tidak ada respon)' : `❌ ${errMsg}`}\n` +
        `• Durasi Cek: \`${latency} ms\`\n\n` +
        `_Hmph! Tuh kan, website-nya mati / macet! Dasar ngasih link kok yang error sih, baka! 😤💥_`
      )
    }

    // 4. Periksa SSL (jika target adalah HTTPS)
    const isHttps = parsed.protocol === 'https:'
    let sslData = null
    if (isHttps) {
      sslData = await getSslInfo(hostname)
    }

    // 5. Analisa Header & Server Stack
    const statusText = getStatusLabel(response.status)
    const serverHeader =
      response.headers.get('server') ||
      (response.headers.get('cf-ray') ? 'Cloudflare Proxy' : null) ||
      (response.headers.get('x-vercel-id') ? 'Vercel' : null) ||
      (response.headers.get('x-github-request-id') ? 'GitHub Pages' : null) ||
      'Tidak Diumumkan'

    const contentType = response.headers.get('content-type') || '-'
    const contentLength = Number(response.headers.get('content-length') || 0)
    const sizeLabel = contentLength > 0 ? formatBytes(contentLength) : '-'
    const pageTitle = extractTitle(responseBody)

    // Security Headers
    const hsts = response.headers.has('strict-transport-security') ? 'Aktif ✅' : 'Tidak Ada ⚠️'
    const xFrame = response.headers.get('x-frame-options') || 'Tidak Dibatasi'

    // Indikator Kecepatan Latensi
    const speedRating =
      latency < 300 ? '⚡ Super Cepat' :
      latency < 800 ? '🟢 Normal' :
      latency < 2000 ? '🟡 Agak Lambat' : '🔴 Sangat Lambat'

    // Cek Redirect
    const finalUrl = response.url
    const isRedirected = finalUrl && finalUrl !== targetUrl

    // 6. Format Pesan Hasil
    let resultText =
      `🌐 *WEBSITE HEALTH & DIAGNOSTIC*\n` +
      `• Target: ${targetUrl}\n` +
      `• Hostname: \`${hostname}\`\n` +
      (isRedirected ? `• Redirected: ${finalUrl}\n` : '') +
      `\n` +
      `📊 *Status & Respon:*\n` +
      `• Status HTTP: ${statusText}\n` +
      `• Response Time: \`${latency} ms\` (${speedRating})\n` +
      `• IP Address: \`${ipAddress}\`\n` +
      `• Web Server: *${serverHeader}*\n` +
      `\n` +
      `🔒 *Keamanan & SSL:*\n`

    if (isHttps && sslData) {
      const expWarn = sslData.daysRemaining <= 15 ? ' ⚠️ (Segera Kadaluwarsa)' : ''
      resultText +=
        `• Protokol: HTTPS (${sslData.protocol}) ✅\n` +
        `• Penerbit SSL: *${sslData.issuer}*\n` +
        `• Masa Berlaku: Sisa *${sslData.daysRemaining} hari* (Exp: ${sslData.validTo})${expWarn}\n` +
        `• HSTS Header: ${hsts}\n` +
        `• Proteksi X-Frame: \`${xFrame}\`\n`
    } else if (isHttps) {
      resultText +=
        `• Protokol: HTTPS ✅\n` +
        `• Status SSL: Aktif (TLS)\n` +
        `• HSTS Header: ${hsts}\n`
    } else {
      resultText +=
        `• Protokol: HTTP (Tidak Terenkripsi / Insecure) ⚠️\n` +
        `• Status SSL: Tidak Aktif ❌\n`
    }

    resultText +=
      `\n` +
      `📄 *Informasi Halaman:*\n` +
      `• Judul Web: "${pageTitle}"\n` +
      `• Tipe Konten: \`${contentType}\`\n` +
      (sizeLabel !== '-' ? `• Ukuran Data: \`${sizeLabel}\`\n` : '') +
      `\n`

    // Pesan Tsundere Sesuai Kondisi
    if (response.status >= 200 && response.status < 300) {
      resultText += `_Hmph! Website-nya online dan sehat kok! Jangan ngerepotin aku buat ngecek hal sepele gini terus, baka! 😤✨_`
    } else if (response.status === 403) {
      resultText += `_Hmph! Website itu ngeblokir akses bot kita! Bukan salahku ya, webnya aja yang protektif banget! 😤🛡️_`
    } else if (response.status >= 400 && response.status < 500) {
      resultText += `_Website-nya mengembalikan error client (${response.status})! Periksa lagi URL yang kamu masukkan, baka! 😤💢_`
    } else {
      resultText += `_Tuh kan, server website-nya lagi error/down (${response.status})! Jangan salahin aku ya! 💥😣_`
    }

    return await m.reply(resultText)
  }
}


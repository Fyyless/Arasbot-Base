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
 * Cek apakah domain diblokir / terindikasi ancaman malware via Cloudflare Security DNS (1.1.1.2)
 */
async function checkMalwareThreat(hostname) {
  try {
    const resolver = new dns.Resolver()
    resolver.setServers(['1.1.1.2'])
    const ips = await resolver.resolve4(hostname).catch(() => [])
    if (Array.isArray(ips) && ips.includes('0.0.0.0')) {
      return true
    }
  } catch {
    // Ignore error
  }
  return false
}

/**
 * Ambil Geolocation & Provider IP Server (Ringkas)
 */
async function getIpGeo(ip) {
  if (!ip || ip === '-' || ip === '127.0.0.1' || ip === '0.0.0.0') return null
  try {
    const res = await fetch(`http://ip-api.com/json/${ip}?fields=status,country,city,isp,org`, {
      signal: AbortSignal.timeout(2500)
    })
    const data = await res.json()
    if (data?.status === 'success') {
      const location = [data.city, data.country].filter(Boolean).join(', ')
      const provider = data.org || data.isp || ''
      return { location, provider }
    }
  } catch {
    // Abaikan jika timeout / limit
  }
  return null
}

/**
 * Deteksi teknologi, CDN, dan framework yang digunakan website
 */
function detectTechnologies(headers, html = '') {
  const techs = []
  const server = (headers.get('server') || '').toLowerCase()
  const poweredBy = (headers.get('x-powered-by') || '').toLowerCase()

  // CDN & Cloud Infrastructure
  if (headers.has('cf-ray') || server.includes('cloudflare')) techs.push('Cloudflare')
  if (headers.has('x-vercel-id')) techs.push('Vercel')
  if (headers.has('x-github-request-id')) techs.push('GitHub Pages')
  if (headers.has('x-amz-cf-id') || server.includes('cloudfront')) techs.push('AWS CloudFront')
  if (headers.has('x-azure-ref')) techs.push('Microsoft Azure')
  if (headers.has('x-fastly-request-id')) techs.push('Fastly')
  if (headers.has('x-litespeed-cache') || server.includes('litespeed')) techs.push('LiteSpeed')
  if (server.includes('nginx')) techs.push('Nginx')
  if (server.includes('apache')) techs.push('Apache')
  if (server.includes('caddy')) techs.push('Caddy')

  // CMS & Frameworks
  if (poweredBy.includes('express')) techs.push('Express.js')
  if (poweredBy.includes('php') || html.includes('/wp-content/')) techs.push('PHP')
  if (poweredBy.includes('next.js') || html.includes('__NEXT_DATA__') || html.includes('/_next/')) techs.push('Next.js')
  if (html.includes('__NUXT__') || html.includes('/_nuxt/')) techs.push('Nuxt.js')
  if (html.includes('wp-content') || html.includes('wp-includes')) techs.push('WordPress')
  if (html.includes('cdn.shopify.com')) techs.push('Shopify')
  if (html.includes('data-reactroot')) techs.push('React')
  if (html.includes('laravel_session') || html.includes('csrf-token')) techs.push('Laravel')

  return techs.length > 0 ? Array.from(new Set(techs)).join(', ') : '-'
}

/**
 * Helper untuk konversi skor (0-100) ke format Bintang & Grade
 */
function scoreToRating(score) {
  const clamped = Math.min(100, Math.max(0, Math.round(score)))
  if (clamped >= 95) return { score: clamped, grade: 'A+', stars: '⭐⭐⭐⭐⭐', label: 'Sempurna' }
  if (clamped >= 85) return { score: clamped, grade: 'A', stars: '⭐⭐⭐⭐☆', label: 'Sangat Baik' }
  if (clamped >= 70) return { score: clamped, grade: 'B', stars: '⭐⭐⭐☆☆', label: 'Baik' }
  if (clamped >= 55) return { score: clamped, grade: 'C', stars: '⭐⭐☆☆☆', label: 'Cukup' }
  if (clamped >= 40) return { score: clamped, grade: 'D', stars: '⭐☆☆☆☆', label: 'Kurang' }
  return { score: clamped, grade: 'F', stars: '☆☆☆☆☆', label: 'Kritis' }
}

/**
 * 1. Rating Keamanan & Enkripsi (Security Rating)
 */
function calcSecurityRating({ isHttps, sslData, headers, isThreat }) {
  let score = 0
  const notes = []

  if (isHttps) {
    score += 30
    if (sslData) {
      if (sslData.daysRemaining >= 30) {
        score += 20
      } else if (sslData.daysRemaining >= 15) {
        score += 12
        notes.push(`Sertifikat SSL tersisa ${sslData.daysRemaining} hari lagi.`)
      } else if (sslData.daysRemaining > 0) {
        score += 6
        notes.push(`PERINGATAN: Sertifikat SSL tersisa ${sslData.daysRemaining} hari lagi!`)
      } else {
        notes.push('PERINGATAN KRITIS: Sertifikat SSL sudah kadaluwarsa!')
      }
    } else {
      score += 15
    }
  } else {
    notes.push('Website tidak memakai HTTPS (tanpa enkripsi SSL/TLS).')
  }

  const cspHeader = headers.get('content-security-policy') || ''
  const hasHsts = headers.has('strict-transport-security')
  const hasXFrame = headers.has('x-frame-options') || cspHeader.includes('frame-ancestors')
  const hasNosniff = (headers.get('x-content-type-options') || '').toLowerCase().includes('nosniff')
  const hasReferrer = headers.has('referrer-policy')
  const hasCsp = !!cspHeader

  if (hasHsts) score += 15
  else if (isHttps) notes.push('Header HSTS belum aktif.')

  if (hasXFrame) score += 15
  else notes.push('Proteksi Clickjacking (X-Frame-Options) belum terpasang.')

  if (hasNosniff) score += 10
  if (hasCsp) score += 5
  if (hasReferrer) score += 5

  if (isThreat) {
    score = Math.max(0, score - 60)
    notes.unshift('🚨 Terindikasi ancaman Malware / Phishing!')
  }

  return {
    ...scoreToRating(score),
    notes,
    hasHsts,
    hasXFrame,
    hasNosniff,
    hasReferrer,
    hasCsp
  }
}

/**
 * 2. Rating Kecepatan & Performa Server (Performance Rating)
 */
function calcPerformanceRating({ latency, status, headers }) {
  let score = 0
  const notes = []

  // Skor Latensi (0 - 45)
  if (latency < 250) {
    score += 45
  } else if (latency < 500) {
    score += 38
  } else if (latency < 1000) {
    score += 28
  } else if (latency < 2000) {
    score += 18
    notes.push(`Respon server agak lambat (${latency} ms).`)
  } else {
    score += 8
    notes.push(`Respon server sangat lambat (> 2 detik).`)
  }

  // Skor Status HTTP (0 - 35)
  if (status >= 200 && status < 300) {
    score += 35
  } else if (status >= 300 && status < 400) {
    score += 28
  } else if (status === 401 || status === 403) {
    score += 20
  } else {
    score += 5
    notes.push(`HTTP status mengembalikan kode ${status}.`)
  }

  // CDN & Kompresi (0 - 20)
  const hasCompression = headers.has('content-encoding') || headers.has('transfer-encoding')
  const hasCdn =
    headers.has('cf-ray') ||
    headers.has('x-vercel-id') ||
    headers.has('x-amz-cf-id') ||
    headers.has('x-cache') ||
    headers.has('x-fastly-request-id')

  if (hasCompression) score += 10
  if (hasCdn) score += 10

  return { ...scoreToRating(score), notes }
}

/**
 * 3. Rating SEO & Kelayakan Tampilan (SEO & Usability Rating)
 */
function calcSeoRating({ title, html, contentType }) {
  let score = 0
  const notes = []

  // Valid Title (0 - 30)
  if (title && title !== '-' && title.length >= 5) {
    score += 30
  } else {
    notes.push('Judul website kosong atau terlalu pendek.')
  }

  // Mobile Viewport (0 - 25)
  const hasViewport = /<meta[^>]*name=["']viewport["']/i.test(html)
  if (hasViewport) {
    score += 25
  } else {
    notes.push('Meta viewport tidak ada (tampilan kurang mobile-friendly).')
  }

  // Meta Description (0 - 20)
  const hasDesc = /<meta[^>]*name=["']description["']/i.test(html)
  if (hasDesc) {
    score += 20
  } else {
    notes.push('Meta deskripsi untuk mesin pencari tidak ditemukan.')
  }

  // Social OpenGraph (0 - 15)
  const hasOg = /<meta[^>]*property=["']og:/i.test(html)
  if (hasOg) {
    score += 15
  }

  // Charset Encoding (0 - 10)
  const hasCharset = /<meta[^>]*charset=/i.test(html) || contentType.toLowerCase().includes('charset')
  if (hasCharset) score += 10

  return {
    ...scoreToRating(score),
    notes,
    hasViewport,
    hasDesc,
    hasOg
  }
}

/**
 * 4. Rating Reputasi & Kepercayaan Domain (Trust & Reputation Rating)
 */
function calcTrustRating({ isThreat, sslData, ipAddress, status, isHttps }) {
  let score = 0
  const notes = []

  // Bebas Ancaman (0 - 40)
  if (!isThreat) {
    score += 40
  } else {
    notes.push('🚨 Domain terdaftar di blacklist malware/phishing!')
  }

  // Kredibilitas SSL Issuer (0 - 30)
  if (isHttps && sslData?.issuer) {
    const issuer = sslData.issuer.toLowerCase()
    const isFamousCa = /digicert|sectigo|let's encrypt|google|cloudflare|amazon|globalsign|comodo|godaddy/i.test(issuer)
    if (isFamousCa) {
      score += 30
    } else {
      score += 20
    }
  } else if (!isHttps) {
    notes.push('Koneksi tidak terenkripsi SSL.')
  }

  // DNS IP Valid (0 - 20)
  if (ipAddress && ipAddress !== '-' && ipAddress !== '127.0.0.1') {
    score += 20
  }

  // Status Web Sehat (0 - 10)
  if (status >= 200 && status < 400) {
    score += 10
  }

  return { ...scoreToRating(score), notes }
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
  description: `> Memeriksa kesehatan, performa, multi-rating keamanan & SEO, SSL, DNS IP, dan teknologi sebuah website.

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
      const match =
        m.quoted.text.match(/https?:\/\/[^\s<>"']+/i) ||
        m.quoted.text.match(/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}[^\s<>"']*/i)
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
    const isHttps = parsed.protocol === 'https:'

    // 2. Parallel DNS Lookup & Threat Intelligence
    let ipAddress = '-'
    let isThreat = false

    try {
      const [lookupResult, threatResult] = await Promise.all([
        dns.lookup(hostname).catch((err) => {
          if (err?.code === 'ENOTFOUND') throw err
          return null
        }),
        checkMalwareThreat(hostname)
      ])

      ipAddress = lookupResult?.address || '-'
      isThreat = threatResult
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

    // 3. Test HTTP & Latensi (Fetch Web + Geo secara paralel)
    const startTime = performance.now()
    const geoPromise = getIpGeo(ipAddress)

    let response = null
    let responseError = null
    let responseBody = ''

    try {
      response = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Arasbot/1.0',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(10000)
      })

      const buffer = Buffer.from(await response.arrayBuffer())
      responseBody = buffer.slice(0, 100000).toString('utf-8')
    } catch (err) {
      responseError = err
    }

    const latency = Math.round(performance.now() - startTime)
    const geoInfo = await geoPromise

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
    const xFrame = response.headers.get('x-frame-options') || 'DENY / SAMEORIGIN'
    const technologies = detectTechnologies(response.headers, responseBody)

    // Indikator Kecepatan Latensi
    const speedRating =
      latency < 250 ? '⚡ Super Cepat' :
      latency < 600 ? '🟢 Normal' :
      latency < 1500 ? '🟡 Agak Lambat' : '🔴 Sangat Lambat'

    // Cek Redirect
    const finalUrl = response.url
    const isRedirected = finalUrl && finalUrl !== targetUrl

    // 6. Hitung Rincian 4 Pilar Rating
    const secRating = calcSecurityRating({
      isHttps,
      sslData,
      headers: response.headers,
      isThreat
    })

    const perfRating = calcPerformanceRating({
      latency,
      status: response.status,
      headers: response.headers
    })

    const seoRating = calcSeoRating({
      title: pageTitle,
      html: responseBody,
      contentType
    })

    const trustRating = calcTrustRating({
      isThreat,
      sslData,
      ipAddress,
      status: response.status,
      isHttps
    })

    // Hitung Rata-rata Skor Keseluruhan
    const overallScore = Math.round(
      secRating.score * 0.35 +
      perfRating.score * 0.25 +
      seoRating.score * 0.20 +
      trustRating.score * 0.20
    )
    const overall = scoreToRating(overallScore)

    // Gabungkan Catatan & Rekomendasi
    const allNotes = Array.from(
      new Set([
        ...secRating.notes,
        ...perfRating.notes,
        ...seoRating.notes,
        ...trustRating.notes
      ])
    ).filter(Boolean)

    // 7. Format Pesan Hasil Multi-Rating
    let resultText =
      `🌐 *WEBSITE HEALTH & MULTI-RATING AUDIT*\n` +
      `• Target: ${targetUrl}\n` +
      `• Hostname: \`${hostname}\`\n` +
      (isRedirected ? `• Redirect: ${finalUrl}\n` : '') +
      `\n` +
      `🏆 *RINGKASAN SKOR KESELURUHAN:*\n` +
      `• Overall Rating: ${overall.stars} (${(overall.score / 20).toFixed(1)} / 5.0)\n` +
      `• Total Health Score: *[ ${overall.grade} ] - ${overall.label} (${overall.score}/100)*\n` +
      `• Status Ancaman: ${isThreat ? '🚨 *TERDETEKSI ANCAMAN (Malware/Phishing)*' : '🛡️ *Aman (Clean / Bebas Malware)*'}\n` +
      `\n` +
      `📊 *RINCIAN 4 PILAR RATING:*\n` +
      `├─ 🔒 *Keamanan & SSL*   : \`[ ${secRating.score}/100 ]\` ${secRating.stars} (${secRating.grade})\n` +
      `├─ ⚡ *Kecepatan Server* : \`[ ${perfRating.score}/100 ]\` ${perfRating.stars} (${perfRating.grade})\n` +
      `├─ 📱 *SEO & Mobile View*: \`[ ${seoRating.score}/100 ]\` ${seoRating.stars} (${seoRating.grade})\n` +
      `└─ 🛡️ *Reputasi & Trust* : \`[ ${trustRating.score}/100 ]\` ${trustRating.stars} (${trustRating.grade})\n` +
      `\n` +
      `📈 *Detail Metrik Server & Kecepatan:*\n` +
      `• Status HTTP: ${statusText}\n` +
      `• Waktu Respon: \`${latency} ms\` (${speedRating})\n` +
      `• IP Server: \`${ipAddress}\`\n` +
      (geoInfo ? `• Lokasi Server: 📍 ${geoInfo.location}${geoInfo.provider ? ` (${geoInfo.provider})` : ''}\n` : '') +
      `• Web Server: *${serverHeader}*\n` +
      (technologies !== '-' ? `• Teknologi Terdeteksi: *${technologies}*\n` : '') +
      `\n` +
      `🔒 *Audit Keamanan & SSL:*\n`

    if (isHttps && sslData) {
      const expWarn = sslData.daysRemaining <= 15 ? ' ⚠️ (Segera Kadaluwarsa)' : ''
      resultText +=
        `• Protokol: HTTPS (${sslData.protocol}) ✅\n` +
        `• Penerbit SSL: *${sslData.issuer}*\n` +
        `• Masa Berlaku: Sisa *${sslData.daysRemaining} hari* (Exp: ${sslData.validTo})${expWarn}\n` +
        `• HSTS Header: ${secRating.hasHsts ? 'Aktif ✅' : 'Tidak Ada ⚠️'}\n` +
        `• Proteksi X-Frame: ${secRating.hasXFrame ? `\`${xFrame}\` ✅` : 'Tidak Ada ⚠️'}\n` +
        `• Content Sniffing: ${secRating.hasNosniff ? '`nosniff` ✅' : 'Tidak Ada ⚠️'}\n` +
        `• Content Security: ${secRating.hasCsp ? 'CSP Aktif ✅' : 'Tidak Ada ⚠️'}\n`
    } else if (isHttps) {
      resultText +=
        `• Protokol: HTTPS ✅\n` +
        `• Status SSL: Aktif (TLS)\n` +
        `• HSTS Header: ${secRating.hasHsts ? 'Aktif ✅' : 'Tidak Ada ⚠️'}\n` +
        `• Proteksi X-Frame: ${secRating.hasXFrame ? `\`${xFrame}\` ✅` : 'Tidak Ada ⚠️'}\n` +
        `• Content Sniffing: ${secRating.hasNosniff ? '`nosniff` ✅' : 'Tidak Ada ⚠️'}\n`
    } else {
      resultText +=
        `• Protokol: HTTP (Insecure / Tanpa Enkripsi) ⚠️\n` +
        `• Status SSL: Tidak Aktif ❌\n`
    }

    resultText +=
      `\n` +
      `📄 *Informasi Halaman & SEO:*\n` +
      `• Judul Web: "${pageTitle}"\n` +
      `• Tampilan HP: ${seoRating.hasViewport ? 'Mendukung Mobile View ✅' : 'Belum Responsif ⚠️'}\n` +
      `• Meta Deskripsi: ${seoRating.hasDesc ? 'Tersedia ✅' : 'Belum Ada ⚠️'}\n` +
      `• Social Sharing: ${seoRating.hasOg ? 'OpenGraph Aktif ✅' : 'Tidak Ada ⚠️'}\n` +
      `• Tipe Konten: \`${contentType}\`\n` +
      (sizeLabel !== '-' ? `• Ukuran Data: \`${sizeLabel}\`\n` : '')

    // Catatan / Rekomendasi
    if (allNotes.length > 0) {
      resultText +=
        `\n` +
        `💡 *Catatan & Rekomendasi Penting:*\n` +
        allNotes.slice(0, 4).map((r) => `• ${r}`).join('\n') +
        `\n`
    }

    resultText += `\n`

    // Pesan Tsundere Sesuai Overall Rating
    if (isThreat) {
      resultText += `_I-ih! Bahaya banget, website ini terindikasi malware/phishing! Jangan coba-coba klik atau masukin data pribadi di situ ya, baka! 💢😱_`
    } else if (overall.score >= 85) {
      resultText += `_Hmph! Website-nya punya rating ${overall.grade} dan bagus banget di semua sektor! Jangan ngerepotin aku buat ngecek ginian terus napa, baka! 😤✨_`
    } else if (overall.score >= 60) {
      resultText += `_Overall ratingnya cuma ${overall.grade}... Masih lumayan sih, tapi pemilik webnya harusnya benerin sektor yang kurang biar makin mantap! 😤🛡️_`
    } else {
      resultText += `_Tuh kan, skor keseluruhannya cuma ${overall.grade} (${overall.score}/100)! Banyak sektor yang memprihatinkan, jangan salahin aku kalau ada apa-apa ya! 💥😣_`
    }

    return await m.reply(resultText)
  }
}

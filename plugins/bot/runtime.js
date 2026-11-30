// plugins/bot/runtime.js

import os from 'os'
import fs from 'fs'
import sharp from 'sharp'
import { formatBytes } from '../../lib/utils.js'
import { settings } from '../../settings.js'

// Nonaktifkan cache sharp agar tidak menimbun memori RAM di libvips
sharp.cache(false)

function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds))
  const seconds = sec % 60
  const minutes = Math.floor((sec / 60) % 60)
  const hours = Math.floor((sec / 3600) % 24)
  const days = Math.floor(sec / 86400)

  const parts = []
  if (days > 0) parts.push(`${days} Hari`)
  if (hours > 0 || days > 0) parts.push(`${hours} Jam`)
  if (minutes > 0 || hours > 0 || days > 0) parts.push(`${minutes} Menit`)
  parts.push(`${seconds} Detik`)

  return {
    text: parts.join(' '),
    compact: `${days}d ${hours}h ${minutes}m ${seconds}s`
  }
}

function getStartTime(uptimeSeconds) {
  const startDate = new Date(Date.now() - uptimeSeconds * 1000)
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(startDate)
}

function getCpuUsage(sampleMs = 80) {
  return new Promise((resolve) => {
    const cpus1 = os.cpus()
    setTimeout(() => {
      const cpus2 = os.cpus()
      let idleDiff = 0
      let totalDiff = 0
      for (let i = 0; i < cpus1.length; i++) {
        const t1 = cpus1[i].times
        const t2 = cpus2[i].times
        const total1 = t1.user + t1.nice + t1.sys + t1.idle + t1.irq
        const total2 = t2.user + t2.nice + t2.sys + t2.idle + t2.irq
        idleDiff += (t2.idle - t1.idle)
        totalDiff += (total2 - total1)
      }
      const usage = totalDiff > 0 ? ((1 - idleDiff / totalDiff) * 100) : 0
      resolve(Math.min(Math.max(usage, 0), 100))
    }, sampleMs)
  })
}

function polarToCartesian(centerX, centerY, radius, angleInDegrees) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180.0
  return {
    x: centerX + radius * Math.cos(angleInRadians),
    y: centerY + radius * Math.sin(angleInRadians)
  }
}

function describeArc(x, y, radius, startAngle, endAngle) {
  const start = polarToCartesian(x, y, radius, endAngle)
  const end = polarToCartesian(x, y, radius, startAngle)
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1'
  return ['M', start.x, start.y, 'A', radius, radius, 0, largeArcFlag, 0, end.x, end.y].join(' ')
}

function renderGauge(cx, cy, radius, percent, strokeColor, glowFilter = '') {
  const startAngle = -135
  const maxSpan = 270
  const endAngle = startAngle + maxSpan
  const currentAngle = startAngle + (Math.min(Math.max(percent, 0), 100) / 100) * maxSpan

  const trackPath = describeArc(cx, cy, radius, startAngle, endAngle)
  const valuePath = describeArc(cx, cy, radius, startAngle, currentAngle)

  const strokeWidth = 15

  return `
    <path d="${trackPath}" fill="none" stroke="#161f33" stroke-width="${strokeWidth}" stroke-linecap="round"/>
    ${glowFilter ? `<path d="${valuePath}" fill="none" stroke="${strokeColor}" stroke-width="${strokeWidth + 5}" stroke-linecap="round" opacity="0.35" filter="url(#${glowFilter})"/>` : ''}
    <path d="${valuePath}" fill="none" stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linecap="round"/>
  `
}

async function renderDashboardImage(data) {
  const width = 807
  const height = 1024

  const svg = `
  <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <!-- Background Gradients -->
      <linearGradient id="bgGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#0c0e18"/>
        <stop offset="50%" stop-color="#090b14"/>
        <stop offset="100%" stop-color="#06070e"/>
      </linearGradient>

      <!-- Glassmorphic Card Surface -->
      <linearGradient id="cardGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#141929" stop-opacity="0.95"/>
        <stop offset="100%" stop-color="#0d111d" stop-opacity="0.95"/>
      </linearGradient>

      <!-- Card Border Gradient -->
      <linearGradient id="borderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#2d3a5c" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#192238" stop-opacity="0.5"/>
      </linearGradient>

      <!-- Neon Gauge Gradients -->
      <linearGradient id="cpuGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#818cf8"/>
        <stop offset="100%" stop-color="#6366f1"/>
      </linearGradient>

      <linearGradient id="ramGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fbbf24"/>
        <stop offset="100%" stop-color="#f59e0b"/>
      </linearGradient>

      <linearGradient id="diskGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#34d399"/>
        <stop offset="100%" stop-color="#10b981"/>
      </linearGradient>

      <!-- App Icon Gradient -->
      <linearGradient id="iconGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#6366f1"/>
        <stop offset="50%" stop-color="#7c3aed"/>
        <stop offset="100%" stop-color="#9333ea"/>
      </linearGradient>

      <!-- Button Gradient -->
      <linearGradient id="pillGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#6366f1"/>
        <stop offset="100%" stop-color="#a855f7"/>
      </linearGradient>

      <!-- Soft Glow Filter -->
      <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="6" result="blur"/>
      </filter>

      <!-- Subtle Technical Grid -->
      <pattern id="subtleGrid" width="28" height="28" patternUnits="userSpaceOnUse">
        <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#1a233a" stroke-width="0.7" opacity="0.4"/>
      </pattern>
    </defs>

    <!-- Background Base -->
    <rect width="${width}" height="${height}" fill="url(#bgGrad)"/>
    <rect width="${width}" height="${height}" fill="url(#subtleGrid)"/>

    <!-- Ambient Corner Glows -->
    <circle cx="80" cy="80" r="160" fill="#6366f1" opacity="0.12" filter="url(#glow)"/>
    <circle cx="720" cy="180" r="180" fill="#a855f7" opacity="0.09" filter="url(#glow)"/>

    <!-- ──────────────── HEADER ──────────────── -->
    <g transform="translate(36, 36)">
      <!-- App Icon Box with rounded corners and double border -->
      <rect x="0" y="0" width="62" height="62" rx="16" fill="url(#iconGrad)"/>
      <rect x="18" y="18" width="26" height="26" rx="7" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.95"/>
      <circle cx="31" cy="31" r="3.2" fill="#ffffff"/>

      <!-- Header Titles -->
      <text x="80" y="32" font-family="'Segoe UI', Arial, sans-serif" font-size="28" font-weight="900" fill="#ffffff" letter-spacing="1.2">
        SYSTEM MONITOR
      </text>
      
      <!-- Live Indicator -->
      <circle cx="88" cy="51" r="5" fill="#22c55e"/>
      <circle cx="88" cy="51" r="9" fill="#22c55e" opacity="0.25"/>
      <text x="103" y="55" font-family="'Segoe UI', Arial, sans-serif" font-size="12.5" font-weight="700" fill="#64748b" letter-spacing="1.5">
        <tspan fill="#4ade80" font-weight="800">LIVE</tspan>  •  REALTIME MONITORING
      </text>
    </g>

    <!-- ──────────────── 3 GAUGES ROW (CPU, RAM, DISK) ──────────────── -->
    <!-- CARD 1: CPU -->
    <g transform="translate(36, 120)">
      <rect width="230" height="258" rx="20" fill="url(#cardGrad)" stroke="url(#borderGrad)" stroke-width="1.3"/>
      
      <text x="22" y="32" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="800" fill="#818cf8" letter-spacing="1">CPU</text>
      <text x="22" y="54" font-family="'Segoe UI', Arial, sans-serif" font-size="17" font-weight="800" fill="#ffffff">CPU USAGE</text>
      <text x="22" y="72" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">${data.cpuCores} Cores • ${data.cpuSpeed}</text>

      <g transform="translate(0, 10)">
        ${renderGauge(115, 134, 46, data.cpuPercent, 'url(#cpuGrad)', 'glow')}
        <text x="115" y="142" font-family="'Segoe UI', Arial, sans-serif" font-size="22" font-weight="900" fill="#ffffff" text-anchor="middle">${data.cpuPercent}%</text>
      </g>

      <g transform="translate(22, 224)">
        <text x="0" y="0" font-family="'Segoe UI', Arial, sans-serif" font-size="10" font-weight="800" fill="#718096" letter-spacing="0.8">USED</text>
        <text x="0" y="17" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" font-weight="800" fill="#ffffff">${data.cpuPercent}%</text>

        <text x="92" y="0" font-family="'Segoe UI', Arial, sans-serif" font-size="10" font-weight="800" fill="#718096" letter-spacing="0.8">MODEL</text>
        <text x="92" y="17" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="700" fill="#e2e8f0">${data.cpuModel.slice(0, 11)}...</text>
      </g>
    </g>

    <!-- CARD 2: RAM -->
    <g transform="translate(288, 120)">
      <rect width="230" height="258" rx="20" fill="url(#cardGrad)" stroke="url(#borderGrad)" stroke-width="1.3"/>
      
      <text x="22" y="32" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="800" fill="#fbbf24" letter-spacing="1">RAM</text>
      <text x="22" y="54" font-family="'Segoe UI', Arial, sans-serif" font-size="17" font-weight="800" fill="#ffffff">MEMORY</text>
      <text x="22" y="72" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Total: ${data.ramTotal}</text>

      <g transform="translate(0, 10)">
        ${renderGauge(115, 134, 46, data.ramPercent, 'url(#ramGrad)', 'glow')}
        <text x="115" y="142" font-family="'Segoe UI', Arial, sans-serif" font-size="22" font-weight="900" fill="#ffffff" text-anchor="middle">${data.ramPercent}%</text>
      </g>

      <g transform="translate(22, 224)">
        <text x="0" y="0" font-family="'Segoe UI', Arial, sans-serif" font-size="10" font-weight="800" fill="#718096" letter-spacing="0.8">USED</text>
        <text x="0" y="17" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" font-weight="800" fill="#ffffff">${data.ramUsed}</text>

        <text x="95" y="0" font-family="'Segoe UI', Arial, sans-serif" font-size="10" font-weight="800" fill="#718096" letter-spacing="0.8">FREE</text>
        <text x="95" y="17" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" font-weight="800" fill="#ffffff">${data.ramFree}</text>
      </g>
    </g>

    <!-- CARD 3: DISK -->
    <g transform="translate(540, 120)">
      <rect width="230" height="258" rx="20" fill="url(#cardGrad)" stroke="url(#borderGrad)" stroke-width="1.3"/>
      
      <text x="22" y="32" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="800" fill="#34d399" letter-spacing="1">DISK</text>
      <text x="22" y="54" font-family="'Segoe UI', Arial, sans-serif" font-size="17" font-weight="800" fill="#ffffff">STORAGE</text>
      <text x="22" y="72" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Total: ${data.diskTotal}</text>

      <g transform="translate(0, 10)">
        ${renderGauge(115, 134, 46, data.diskPercent, 'url(#diskGrad)', 'glow')}
        <text x="115" y="142" font-family="'Segoe UI', Arial, sans-serif" font-size="22" font-weight="900" fill="#ffffff" text-anchor="middle">${data.diskPercent}%</text>
      </g>

      <g transform="translate(22, 224)">
        <text x="0" y="0" font-family="'Segoe UI', Arial, sans-serif" font-size="10" font-weight="800" fill="#718096" letter-spacing="0.8">USED</text>
        <text x="0" y="17" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" font-weight="800" fill="#ffffff">${data.diskUsed}</text>

        <text x="95" y="0" font-family="'Segoe UI', Arial, sans-serif" font-size="10" font-weight="800" fill="#718096" letter-spacing="0.8">FREE</text>
        <text x="95" y="17" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" font-weight="800" fill="#ffffff">${data.diskFree}</text>
      </g>
    </g>

    <!-- SECTION 1: SYSTEM INFORMATION -->
    <g transform="translate(36, 400)">
      <rect width="734" height="126" rx="20" fill="url(#cardGrad)" stroke="url(#borderGrad)" stroke-width="1.3"/>
      
      <text x="26" y="34" font-family="'Segoe UI', Arial, sans-serif" font-size="15.5" font-weight="800" fill="#ffffff" letter-spacing="0.8">
        SYSTEM INFORMATION
      </text>

      <g transform="translate(26, 56)">
        <g transform="translate(0, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Hostname</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">${data.hostname.slice(0, 14)}</text>
        </g>

        <g transform="translate(172, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Platform</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">${data.platform}</text>
        </g>

        <g transform="translate(348, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Bot Uptime</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">${data.botUptime}</text>
        </g>

        <g transform="translate(524, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Server Uptime</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">${data.serverUptime}</text>
        </g>
      </g>
    </g>

    <!-- SECTION 2: NODE.JS RUNTIME -->
    <g transform="translate(36, 546)">
      <rect width="734" height="126" rx="20" fill="url(#cardGrad)" stroke="url(#borderGrad)" stroke-width="1.3"/>
      
      <text x="26" y="34" font-family="'Segoe UI', Arial, sans-serif" font-size="15.5" font-weight="800" letter-spacing="0.8">
        <tspan fill="#eab308">NODE.JS</tspan> <tspan fill="#22c55e">RUNTIME</tspan>
      </text>

      <g transform="translate(26, 56)">
        <g transform="translate(0, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Runtime</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">${data.runtimeName}</text>
        </g>

        <g transform="translate(172, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">RSS</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="800" fill="#38bdf8">${data.rss}</text>
        </g>

        <g transform="translate(348, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Heap Used</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">${data.heapUsed}</text>
        </g>

        <g transform="translate(524, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Heap Total</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">${data.heapTotal}</text>
        </g>
      </g>
    </g>

    <!-- SECTION 3: NETWORK -->
    <g transform="translate(36, 692)">
      <rect width="734" height="126" rx="20" fill="url(#cardGrad)" stroke="url(#borderGrad)" stroke-width="1.3"/>
      
      <text x="26" y="34" font-family="'Segoe UI', Arial, sans-serif" font-size="15.5" font-weight="800" fill="#ffffff" letter-spacing="0.8">
        NETWORK
      </text>

      <g transform="translate(26, 56)">
        <g transform="translate(0, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Download</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">N/A</text>
        </g>

        <g transform="translate(172, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Upload</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#ffffff">N/A</text>
        </g>

        <g transform="translate(348, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Ping</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="700" fill="#818cf8">${data.ping}</text>
        </g>

        <g transform="translate(524, 0)">
          <text x="0" y="14" font-family="'Segoe UI', Arial, sans-serif" font-size="12" font-weight="600" fill="#718096">Status</text>
          <text x="0" y="38" font-family="'Segoe UI', Arial, sans-serif" font-size="15" font-weight="900" fill="#22c55e">Online</text>
        </g>
      </g>
    </g>

    <!-- ──────────────── FOOTER ──────────────── -->
    <g transform="translate(36, 856)">
      <text x="0" y="24" font-family="'Segoe UI', Arial, sans-serif" font-size="13" font-weight="600" fill="#64748b">
        ${data.botName}  <tspan fill="#334155">|</tspan>  Generated: ${data.genDate}
      </text>

      <!-- Pill Badge Right -->
      <g transform="translate(${734 - 120}, 4)">
        <rect width="120" height="34" rx="17" fill="url(#pillGrad)"/>
        <text x="60" y="22" font-family="'Segoe UI', Arial, sans-serif" font-size="13.5" font-weight="800" fill="#ffffff" text-anchor="middle">
          ⚡ ${data.ping}
        </text>
      </g>
    </g>
  </svg>
  `

  // 1. Supersampling 2x (density 144) agar teks dan kurva vektor tidak pixelated / blur
  // 2. Resampling Lanczos3 ke 807 x 1024 agar pas di ukuran kartu media WhatsApp
  // 3. Mozjpeg 96 dengan 4:4:4 chroma subsampling agar warna tidak pudar / pecah
  return await sharp(Buffer.from(svg), { density: 144 })
    .resize(width, height, { kernel: 'lanczos3' })
    .jpeg({ quality: 96, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toBuffer()
}

export default {
  command: 'runtime',
  alias: ['uptime', 'rt', 'botrun'],
  category: 'bot',
  description: 'Menampilkan dashboard visual telemetri runtime bot dan metrik sistem ultra tajam.',
  typing: true,

  async execute(m, { client }) {
    const startTime = Date.now()

    // 1. Durasi uptime bot & server
    const botUptimeSec = process.uptime()
    const botDuration = formatDuration(botUptimeSec)
    const serverDuration = formatDuration(os.uptime())
    const startDateStr = getStartTime(botUptimeSec)

    // 2. CPU Telemetry
    const cpus = os.cpus() || []
    const cpuCores = cpus.length || 1
    const cpuSpeed = cpus[0]?.speed ? `${(cpus[0].speed / 1000).toFixed(1)} GHz` : 'N/A'
    const cpuModel = cpus[0]?.model ? cpus[0].model.replace(/\s+/g, ' ').trim() : 'Standard CPU'
    const cpuUsage = await getCpuUsage(80)
    const cpuPercent = Number(cpuUsage.toFixed(1))

    // 3. RAM Server
    const totalMem = os.totalmem()
    const freeMem = os.freemem()
    const usedMem = totalMem - freeMem
    const memPercent = Number(((usedMem / totalMem) * 100).toFixed(1))

    // 4. Disk Storage
    let diskTotalBytes = 0
    let diskFreeBytes = 0
    let diskUsedBytes = 0
    let diskPercent = 0
    try {
      if (typeof fs.statfsSync === 'function') {
        const disk = fs.statfsSync(process.cwd())
        diskTotalBytes = Number(disk.blocks) * Number(disk.bsize)
        diskFreeBytes = Number(disk.bfree) * Number(disk.bsize)
        diskUsedBytes = diskTotalBytes - diskFreeBytes
        diskPercent = diskTotalBytes > 0 ? Number(((diskUsedBytes / diskTotalBytes) * 100).toFixed(1)) : 0
      }
    } catch {}

    // 5. Node.js Memory & Info
    const mem = process.memoryUsage()
    const rssStr = formatBytes(mem.rss)
    const heapUsedStr = formatBytes(mem.heapUsed)
    const heapTotalStr = formatBytes(mem.heapTotal)
    const nodeVer = process.version
    const platformStr = `${os.platform()} (${os.arch()})`
    const botName = settings?.botName || 'Arasbot'

    // 6. Response Latency
    const elapsed = Date.now() - startTime
    // serializer tidak punya m.messageTimestamp; pakai m.timestampSeconds (detik Unix).
    const ts = Number(m.timestampSeconds)
    const msgPing = Number.isFinite(ts) && ts > 0
      ? Math.max(1, Math.round(Math.abs(Date.now() - ts * 1000)))
      : elapsed
    const pingStr = `${msgPing} ms`

    // 7. Generate Date WIB
    const genDate = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(new Date()).replace(/\./g, ':')

    // Render dashboard grafis HD ultra tajam
    const dashboardBuffer = await renderDashboardImage({
      botName,
      ping: pingStr,
      cpuPercent,
      cpuModel,
      cpuCores,
      cpuSpeed,
      ramTotal: formatBytes(totalMem),
      ramUsed: formatBytes(usedMem),
      ramFree: formatBytes(freeMem),
      ramPercent: memPercent,
      diskTotal: formatBytes(diskTotalBytes, 0),
      diskUsed: formatBytes(diskUsedBytes, 0),
      diskFree: formatBytes(diskFreeBytes, 0),
      diskPercent,
      hostname: os.hostname(),
      platform: platformStr,
      botUptime: botDuration.compact,
      serverUptime: serverDuration.compact,
      runtimeName: `Node.js ${nodeVer}`,
      rss: rssStr,
      heapUsed: heapUsedStr,
      heapTotal: heapTotalStr,
      genDate
    }).catch((err) => {
      console.error('[runtime.js] Gagal render dashboard image:', err)
      return null
    })

    const caption =
      `*System Runtime Monitor*\n\n` +
      `⏱️ *Bot Uptime:* ${botDuration.text}\n` +
      `🚀 *Server Uptime:* ${serverDuration.text}\n` +
      `📅 *Aktif Sejak:* ${startDateStr} WIB\n\n` +
      `📊 *Metrik & Penggunaan Sumber Daya:*\n` +
      `  ◦ *CPU:* ${cpuModel} (${cpuCores} Cores) — ${cpuPercent}%\n` +
      `  ◦ *RAM Server:* ${formatBytes(usedMem)} / ${formatBytes(totalMem)} (${memPercent}%)\n` +
      `  ◦ *Disk Storage:* ${formatBytes(diskUsedBytes, 0)} / ${formatBytes(diskTotalBytes, 0)} (${diskPercent}%)\n` +
      `  ◦ *RAM Bot (RSS):* ${rssStr}\n` +
      `  ◦ *Heap Memory:* ${heapUsedStr} / ${heapTotalStr}\n` +
      `  ◦ *Platform:* ${platformStr} • Node.js ${nodeVer}\n` +
      `  ◦ *Engine:* Zapo-JS Core • SQLite (WAL)\n` +
      `  ◦ *Response Latency:* ${pingStr}\n\n` +
      `_Hmph! Aku masih aktif dan kuat nemenin kamu kok, baka! Jangan dipikir aku bakal gampang lelah ya! 😤✨_`

    if (dashboardBuffer && client?.message?.send) {
      return client.message.send(m.chat, {
        type: 'image',
        media: dashboardBuffer,
        caption
      }, {
        quote: m.raw
      })
    }

    return m.reply(caption)
  }
}

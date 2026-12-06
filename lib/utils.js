// lib/utils.js

import { parsePhoneJid } from 'zapo-js'
import os from 'os'
import chalk from 'chalk'
import sharp from 'sharp'
import { confirmParticipantAction } from '../db/groupCache.js'
import { settings } from '../settings.js'

// Matikan cache internal libvips agar tidak menahan memory pool di RAM
sharp.cache(false)
sharp.simd(true)

const JID_RE = /^\d+@(s\.whatsapp\.net|lid)$/

function isJid(value) {
  return JID_RE.test(String(value || ''))
}

function isValidTargetJid(jid) {
  const value = String(jid || '')
  return !!value && !value.endsWith('@g.us') && !value.endsWith('@newsletter')
}

export function normalizeTarget(value) {
  const target = String(value || '').trim().replace(/^@/, '')
  if (!target) return null
  if (isJid(target)) return target
  if (/^\d+$/.test(target)) return parsePhoneJid(target)
  return null
}

export function extractTarget(m, args = [], { multiple = false } = {}) {
  const targets = new Set()
  const mentionedNumbers = new Set(
    [...(m.rawMentionedJid || []), ...(m.mentionedJid || [])]
      .map((jid) => String(jid).split(':')[0].split('@')[0])
  )

  const quoted = normalizeTarget(m.quoted?.sender)
  if (quoted && isValidTargetJid(quoted)) targets.add(quoted)

  for (const mentioned of m.mentionedJid || []) {
    const target = normalizeTarget(mentioned)
    if (target && isValidTargetJid(target)) targets.add(target)
  }

  args.join(' ').trim().split(/[\s,]+/).filter(Boolean).forEach((part) => {
    if (part.startsWith('@') && mentionedNumbers.has(part.slice(1))) return
    const target = normalizeTarget(part)
    if (target && isValidTargetJid(target)) targets.add(target)
  })

  const result = [...targets]
  if (multiple) return result
  return result[0] ?? null
}

const PARTICIPANT_ACTION_STATUS = {
  403: 'Tidak diizinkan atau dibatasi pengaturan privasi.',
  404: 'Nomor tidak ditemukan atau sudah tidak aktif di WhatsApp.',
  408: 'Aksi tidak diizinkan untuk anggota ini.',
  409: 'Status anggota tidak sesuai dengan aksi yang diminta.',
  500: 'Server WhatsApp sedang sibuk, coba lagi beberapa saat lagi.'
}

const PARTICIPANT_ACTION_CONFLICTS = {
  add: 'Orangnya udah ada di dalam grup, baka! 🙄',
  remove: 'Orangnya emang udah nggak ada di grup tahu! 🙄',
  promote: 'Dia kan emang udah jadi admin, baka! 🙄',
  demote: 'Dia emang bukan admin, mau diturunin dari mana coba?! 🙄'
}

export function getParticipantActionStatus(code, action) {
  if (code === 409 && PARTICIPANT_ACTION_CONFLICTS[action]) {
    return PARTICIPANT_ACTION_CONFLICTS[action]
  }
  return PARTICIPANT_ACTION_STATUS[code] || 'Gagal memproses aksi untuk anggota ini.'
}

export function formatActionResults(results, successTitle, failureTitle, action, { mention = false } = {}) {
  const display = (jid) => mention ? `@${String(jid).split('@')[0]}` : jid
  const success = results.filter(({ status }) => status === 'ok').map(({ jid }) => display(jid))
  const failed = results
    .filter(({ status }) => status !== 'ok')
    .map(({ jid, code }) => `${display(jid)}: ${getParticipantActionStatus(code, action)}`)
  const section = (title, values) => values.length
    ? `${title}\n${values.map((value) => `• ${value}`).join('\n')}`
    : ''
  return [section(successTitle, success), section(failureTitle, failed)].filter(Boolean).join('\n\n')
}

export function formatTargetUsage(m) {
  return `B-Baka! Format perintah kamu salah tahu! 💢😤\n\nKasih tahu targetnya dong, gini caranya:\n• \`${m.prefix}${m.command} @mention\`\n• \`${m.prefix}${m.command} 628xxx\`\n• Atau reply pesan targetnya langsung!`
}

export async function executeParticipantAction(m, { client }, options) {
  const targets = options.targets ?? extractTarget(m, options.args ?? [], { multiple: true })
  if (!targets.length) return m.reply(formatTargetUsage(m))

  let results
  try {
    results = await client.group[options.method](m.chat, targets)
  } catch (err) {
    const isIq500 = /\(500:\s*internal-server-error\)/i.test(err?.message || '')
    const confirmed = isIq500 && await confirmParticipantAction(m.chat, client, targets, options.action).catch(() => false)
    if (!confirmed) throw err

    const text = `${options.successTitle}\n${targets.map((target) => `• @${target.split('@')[0]}`).join('\n')}`
    return m.reply(text, { mentions: targets })
  }

  const text = formatActionResults(results, options.successTitle, options.failureTitle, options.action, { mention: true })
  return m.reply(text, {
    mentions: [...new Set(results.map((result) => result.jid).filter(Boolean))]
  })
}

export function lazy(obj, key, compute) {
  let cached
  let resolved = false
  Object.defineProperty(obj, key, {
    get() {
      if (!resolved) {
        cached = compute.call(obj, obj)
        resolved = true
      }
      return cached
    },
    enumerable: true,
    configurable: true
  })
}

export function detectMediaType(mime) {
  if (!mime || typeof mime !== 'string') return null
  const cleanMime = mime.toLowerCase()
  if (cleanMime.startsWith('image/webp')) return 'sticker'
  if (cleanMime.startsWith('image/')) return 'image'
  if (cleanMime.startsWith('video/')) return 'video'
  if (cleanMime.startsWith('audio/')) return 'audio'
  return 'document'
}

export function formatBytes(bytes, decimals = 2) {
  if (!bytes || bytes === 0) return '0 B'
  const k = 1024
  const dm = decimals < 0 ? 0 : decimals
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`
}

/**
 * Menampilkan spesifikasi server ke console (dipanggil sebelum kode pairing).
 */
export function logServerInfo() {
  const cpus = os.cpus() || []
  const cpuModel = (cpus[0]?.model || 'Unknown CPU').replace(/\s+/g, ' ').trim()
  const cores = cpus.length || 1
  const speed = cpus[0]?.speed ? `${(cpus[0].speed / 1000).toFixed(2)} GHz` : 'N/A'

  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const usedMem = totalMem - freeMem
  const memPercent = totalMem > 0 ? ((usedMem / totalMem) * 100).toFixed(1) : '0.0'

  const up = os.uptime()
  const days = Math.floor(up / 86400)
  const hours = Math.floor((up % 86400) / 3600)
  const minutes = Math.floor((up % 3600) / 60)
  const seconds = Math.floor(up % 60)
  const uptimeStr = `${days}d ${hours}h ${minutes}m ${seconds}s`

  const line = chalk.gray('────────────────────────────────────────')
  const kv = (k, v) => `${chalk.cyan(k.padEnd(10))}: ${chalk.white(v)}`

  console.log(
    [
      line,
      chalk.bold.magenta(`  ${settings.botName || 'Bot'} · SERVER INFO`),
      line,
      kv('Node', process.version),
      kv('Platform', `${os.platform()} (${os.arch()})`),
      kv('CPU', cpuModel),
      kv('Cores', `${cores} @ ${speed}`),
      kv('RAM', `${formatBytes(usedMem)} / ${formatBytes(totalMem)} (${memPercent}%)`),
      kv('Hostname', os.hostname()),
      kv('Uptime', uptimeStr),
      kv('PID', String(process.pid)),
      line
    ].join('\n')
  )
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Mengunggah buffer file (gambar, video, audio, dokumen) ke Catbox.moe
 * @param {Buffer|Uint8Array} buffer
 * @param {string} filename
 * @returns {Promise<string>} Direct URL Catbox
 */
export async function uploadToCatbox(buffer, filename = 'image.png') {
  if (!buffer) throw new Error('Buffer tidak valid untuk diunggah.')
  const fd = new FormData()
  fd.append('reqtype', 'fileupload')
  fd.append('fileToUpload', new Blob([buffer]), filename)
  const res = await fetch('https://catbox.moe/user/api.php', {
    method: 'POST',
    body: fd,
    signal: AbortSignal.timeout(25000)
  })
  if (!res.ok) throw new Error(`Catbox upload failed (${res.status})`)
  const url = await res.text()
  if (!url || !url.startsWith('http')) {
    throw new Error('Gagal mengunggah file ke Catbox.')
  }
  return url.trim()
}

let cachedThumbUrl = null
let cachedThumbBuffer = null
let thumbFetchPromise = null

/**
 * Mengambil buffer thumbnail untuk link preview dengan caching in-memory
 * @param {string} url
 * @returns {Promise<Buffer|null>}
 */
export async function getLinkPreviewThumbnail(url) {
  if (!url || typeof url !== 'string') return null
  if (cachedThumbUrl === url && cachedThumbBuffer) {
    return cachedThumbBuffer
  }
  if (thumbFetchPromise && cachedThumbUrl === url) {
    return thumbFetchPromise
  }
  cachedThumbUrl = url
  thumbFetchPromise = (async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const rawBuf = Buffer.from(await res.arrayBuffer())
      let finalBuf = rawBuf
      try {
        finalBuf = await sharp(rawBuf)
          .resize(300, 300, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 75 })
          .toBuffer()
      } catch (sharpErr) {
        console.warn('[linkPreview] Sharp resize fallback:', sharpErr?.message)
      }
      cachedThumbBuffer = finalBuf
      return finalBuf
    } catch (err) {
      console.error('[linkPreview] Gagal mengambil thumbnail:', err?.message || err)
      return cachedThumbBuffer || null
    } finally {
      thumbFetchPromise = null
    }
  })()
  return thumbFetchPromise
}




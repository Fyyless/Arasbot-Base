// lib/isBot.js

/**
 * Heuristic Multi-Layer Bot Detection Engine
 * Menganalisa tanda tangan ID, struktur payload Protobuf, status perangkat, dan token/text bot.
 * 
 * By : Les
 * Channel : https://whatsapp.com/channel/0029Vb98AhwKgsNrzUORpF0q
 * Note : Jangan hapus watermake, hargai pembuat
 */

// Regex database tanda tangan bot
const REGEX_BAILEYS_CLASSIC = /^3EB0[A-F0-9]{8,20}$/i
// Baileys `generateMessageID()` pakai randomBytes(18) -> `3EB0` + 36 hex (40 char).
const REGEX_BAILEYS_LONG = /^3EB0[A-F0-9]{30,40}$/i
// Zapo (mobile-primary) membangkitkan message id 16 byte md5 dengan byte
// pertama DIPAKSA 0xAC -> selalu diawali "AC" + 30 hex (32 char). Baileys &
// whatsmeow tidak punya format ini, jadi prefiks AC = ciri khas zapo mobile.
// Catatan: zapo mode companion tetap pakai `3EB0` (sama seperti Baileys).
const REGEX_ZAPO_MOBILE = /^AC[0-9A-F]{30}$/
const REGEX_BAILEYS_V5 = /^BAE5[A-F0-9]{16}$/i
const REGEX_BAILEYS_VARIANT = /^(B1E|B2E|3EB)[A-F0-9]+$/i
const REGEX_WPPCONNECT = /^(true|false)_[0-9]+@.+_[A-F0-9]+/i
const REGEX_UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const REGEX_CUSTOM_PREFIX = /^(BAILEYS|BOT|ZAPO|ARAS|NEO|LYFE|DAP|STORE|KYUU|VIP)[\-_]/i

// Regex pola WhatsApp Mobile resmi
const REGEX_OFFICIAL_ANDROID = /^[0-9A-F]{32}$/
const REGEX_OFFICIAL_IOS = /^[0-9A-Z]{20,24}$/

// Tipe pesan interaktif yang mustahil dikirim oleh user HP biasa
const INTERACTIVE_TYPES = new Set([
  'interactiveMessage',
  'templateMessage',
  'buttonsMessage',
  'listMessage',
  'buttonsResponseMessage',
  'templateButtonReplyMessage',
  'listResponseMessage'
])

// Keyword pola output bot
const REGEX_BOT_TEXT_SIG = /(?:speed|latency|runtime|ping)\s*:\s*\d+(?:\.\d+)?\s*(?:ms|detik|s)|(?:powered\s+by|creator\s*:|developer\s*:|owner\s*:)|(?:╔═|╭─|┌─|───❖|乂\s*[A-Z\s]+-?\s*MENU\s*乂)/i

import Database from 'better-sqlite3'
import { SESSION_DB_PATH } from './paths.js'

let sessionDb = null
process.once('exit', () => {
  try { sessionDb?.close() } catch {}
})
function getCompanionDeviceFromDb(userJid) {
  if (!userJid) return null
  try {
    if (!sessionDb) {
      sessionDb = new Database(SESSION_DB_PATH, { readonly: true, fileMustExist: true })
      sessionDb.pragma('cache_size = -1000')
      sessionDb.pragma('mmap_size = 0')
    }
    const cleanUser = String(userJid).split('@')[0].split(':')[0]
    const row = sessionDb
      .prepare('SELECT device FROM signal_session WHERE user = ? AND device > 0 ORDER BY device DESC LIMIT 1')
      .get(cleanUser)
    return row?.device ? Number(row.device) : null
  } catch {
    return null
  }
}

/**
 * Melakukan analisa mendalam terhadap sebuah pesan
 * @param {object} targetMsg - Pesan yang dianalisa (m atau m.quoted)
 * @returns {object} Hasil analisa komprehensif
 */
export function analyzeMessageBot(targetMsg) {
  if (!targetMsg) return null

  // 1. Ekstraksi Message ID, Chat & Sender
  const msgId = String(
    targetMsg.id ||
    targetMsg.key?.id ||
    targetMsg.stanzaId ||
    ''
  ).trim()

  const chatJid = String(
    targetMsg.chat ||
    targetMsg.key?.remoteJid ||
    ''
  ).trim()

  const idLength = msgId.length

  const sender = String(
    targetMsg.sender ||
    targetMsg.key?.participant ||
    targetMsg.key?.remoteJid ||
    ''
  )

  let rawParticipant = String(
    targetMsg.rawParticipant ||
    targetMsg.key?.rawParticipant ||
    targetMsg.rawNode?.attrs?.participant ||
    targetMsg.raw?.rawNode?.attrs?.participant ||
    targetMsg.key?.participant ||
    targetMsg.raw?.key?.participant ||
    ''
  )

  let foundInCrm = false
  // Jika rawParticipant belum ada segment device (:colon), coba cek crmstore
  if (!rawParticipant.includes(':') && msgId && global.crmstore?.loadNode) {
    try {
      const storedNode = global.crmstore.loadNode(msgId, chatJid) || global.crmstore.loadNode(msgId)
      if (storedNode?.attrs?.participant) {
        rawParticipant = storedNode.attrs.participant
        foundInCrm = true
      }
    } catch {}
  }
  if (!rawParticipant) {
    rawParticipant = sender
  }

  const pushName = targetMsg.pushName || targetMsg.name || 'User'
  const msgType = targetMsg.type || targetMsg.mtype || 'extendedTextMessage'
  const textContent = String(targetMsg.text || targetMsg.body || targetMsg.caption || '')

  // 2. Analisa Perangkat (Device Verification - DV Check)
  let isUseDevice = false
  let deviceId = 'primary'
  let deviceStatus = 'Primary'
  let dvCheck = 'OK'
  let dvPoints = 0

  let parsedDevId = null
  const devMatch = rawParticipant.match(/:(\d+)@/)
  if (devMatch) {
    parsedDevId = Number(devMatch[1])
  } else if (targetMsg.senderDevice !== undefined && targetMsg.senderDevice !== null && Number(targetMsg.senderDevice) > 0) {
    parsedDevId = Number(targetMsg.senderDevice)
  } else if (targetMsg.key?.senderDevice !== undefined && targetMsg.key?.senderDevice !== null && Number(targetMsg.key.senderDevice) > 0) {
    parsedDevId = Number(targetMsg.key.senderDevice)
  }

  // Fallback ke signal_session SQLite HANYA jika pesan tidak ditemukan di crmstore
  if (!foundInCrm && (parsedDevId === null || parsedDevId === 0) && sender) {
    const companionDbDev = getCompanionDeviceFromDb(sender) || getCompanionDeviceFromDb(rawParticipant)
    if (companionDbDev) {
      parsedDevId = companionDbDev
    }
  }

  if (parsedDevId !== null && parsedDevId > 0) {
    isUseDevice = true
    deviceId = `:${parsedDevId}`
    deviceStatus = 'Companion'
    dvCheck = `WARNING (Linked Device ${deviceId})`
    dvPoints = 15
  }

  // 3. Analisa Message ID (ID Check & Platform)
  let platform = 'android'
  let idCheck = 'OK'
  let idPoints = 0
  const suspiciousIndicators = []

  if (REGEX_BAILEYS_CLASSIC.test(msgId)) {
    platform = 'baileys / zapo'
    idCheck = 'FAIL (Baileys/Zapo Signature)'
    idPoints = 40
    suspiciousIndicators.push('ID Baileys/Zapo (3EB0)')
  } else if (REGEX_BAILEYS_LONG.test(msgId)) {
    platform = 'baileys / zapo'
    idCheck = 'FAIL (Baileys/Zapo Long Signature)'
    idPoints = 40
    suspiciousIndicators.push('ID Baileys/Zapo (3EB0 long)')
  } else if (REGEX_ZAPO_MOBILE.test(msgId)) {
    platform = 'zapo (mobile)'
    idCheck = 'FAIL (Zapo Mobile Signature)'
    idPoints = 40
    suspiciousIndicators.push('ID Zapo Mobile (AC)')
  } else if (REGEX_BAILEYS_V5.test(msgId)) {
    platform = 'baileys (v5)'
    idCheck = 'FAIL (Baileys v5 Signature)'
    idPoints = 40
    suspiciousIndicators.push('ID Baileys v5 (BAE5)')
  } else if (REGEX_BAILEYS_VARIANT.test(msgId)) {
    platform = 'baileys'
    idCheck = 'FAIL (Baileys Variant Signature)'
    idPoints = 35
    suspiciousIndicators.push('ID Baileys Variant')
  } else if (REGEX_WPPCONNECT.test(msgId)) {
    platform = 'wppconnect / wa-web.js'
    idCheck = 'FAIL (WPPConnect/WA-Web Signature)'
    idPoints = 40
    suspiciousIndicators.push('ID Wrapper WA-Web')
  } else if (REGEX_UUID_V4.test(msgId)) {
    platform = 'whatsmeow / pywa (uuid)'
    idCheck = 'FAIL (UUID v4 Signature)'
    idPoints = 35
    suspiciousIndicators.push('ID Format UUID v4')
  } else if (REGEX_CUSTOM_PREFIX.test(msgId)) {
    platform = 'custom bot'
    idCheck = 'FAIL (Custom Bot Signature)'
    idPoints = 45
    suspiciousIndicators.push('ID Custom Bot Prefix')
  } else if (REGEX_OFFICIAL_ANDROID.test(msgId)) {
    platform = 'android'
    idCheck = 'OK'
  } else if (REGEX_OFFICIAL_IOS.test(msgId)) {
    platform = 'ios'
    idCheck = 'OK'
  } else if (idLength > 0 && (idLength < 16 || idLength > 36 || /[^0-9A-Za-z]/.test(msgId))) {
    platform = isUseDevice ? 'linked client' : 'unknown'
    idCheck = 'WARNING (ID Anomaly Length/Char)'
    idPoints = 20
    suspiciousIndicators.push('Panjang/Format ID Anomali')
  } else {
    platform = isUseDevice ? 'web / desktop' : 'android'
    idCheck = 'OK'
  }

  // 4. Analisa Payload Protokol (Payload Format - PF Check)
  let pfCheck = 'OK'
  let pfPoints = 0

  const rawMessage = targetMsg.raw?.message || targetMsg.rawMessage || {}
  const hasInteractive =
    INTERACTIVE_TYPES.has(msgType) ||
    Boolean(rawMessage.interactiveMessage || rawMessage.buttonsMessage || rawMessage.templateMessage || rawMessage.listMessage)

  if (hasInteractive) {
    pfCheck = `FAIL (Interactive Payload: ${msgType})`
    pfPoints = 50
    suspiciousIndicators.push(`Payload ${msgType}`)
  }

  // Cek apakah mengutip Fake Quote Newsletter
  const quotedMsg = targetMsg.quoted?.rawMessage || targetMsg.contextInfo?.quotedMessage || {}
  if (quotedMsg.newsletterAdminInviteMessage || targetMsg.quoted?.type === 'newsletterAdminInviteMessage') {
    pfCheck = 'WARNING (Injected Newsletter Quote)'
    pfPoints = 35
    suspiciousIndicators.push('Injeksi Fake Quote Newsletter')
  }

  // 5. Analisa Teks & Token (TK Check)
  let tkCheck = 'OK'
  let tkPoints = 0

  if (REGEX_BOT_TEXT_SIG.test(textContent)) {
    tkCheck = 'SUSPICIOUS (Bot Watermark / Menu)'
    tkPoints = 25
    suspiciousIndicators.push('Watermark/Header Menu Bot')
  }

  if (isUseDevice && dvPoints > 0) {
    suspiciousIndicators.push('Perangkat Tertaut (Linked Device)')
  }

  // 6. Hitung Total Bobot & Tentukan Status/Verdict
  const totalBobot = idPoints + pfPoints + dvPoints + tkPoints

  const isBot = totalBobot >= 40 || pfPoints >= 50 || idPoints >= 40

  let status = '📱 WHATSAPP MOBILE'
  let keyakinan = '🟢 Rendah'
  let verdict = '✅ OFFICIAL CLIENT'
  let analisis = 'Pola metadata masih sesuai dengan aplikasi WhatsApp pada perangkat seluler.'

  if (isBot) {
    status = '🤖 WHATSAPP BOT (SUSPICIOUS)'
    verdict = '❌ BOT DETECTED'
    if (totalBobot >= 70) {
      keyakinan = '🔴 Sangat Tinggi'
    } else {
      keyakinan = '🟠 Tinggi'
    }
    analisis = `Terdeteksi indikator kuat aktivitas skrip/bot eksternal (${suspiciousIndicators.join(', ')}).`
  } else if (totalBobot > 0) {
    status = '📱 WHATSAPP CLIENT (UNKNOWN)'
    verdict = '⚠️ SUSPICIOUS CLIENT'
    keyakinan = '🟡 Sedang'
    analisis = 'Ditemukan anomali kecil pada metadata, namun belum cukup kuat untuk dipastikan sebagai bot.'
  }

  return {
    sender,
    pushName,
    status,
    device: platform,
    deviceId,
    deviceStatus,
    messageId: msgId || '-',
    idLength,
    messageType: msgType,
    dataSource: 'Database (Deep)',
    totalBobot,
    keyakinan,
    analisis,
    indikator: suspiciousIndicators.length ? suspiciousIndicators.join(', ') : 'Tidak ditemukan indikator mencurigakan.',
    tkCheck,
    dvCheck,
    pfCheck,
    idCheck,
    isUseDevice,
    isBot,
    verdict
  }
}

/**
 * Format Output Contoh 2 (.isbot2 - Model Scoring Bobot)
 */
export function formatIsBot1(res) {
  let text = '🔍 *BOT DETECTION RESULT*\n\n'
  text += `Status : ${res.status}\n`
  text += `Device : \`${res.device}\`\n`
  text += `Device ID : \`${res.deviceId}\`\n`
  text += `Message ID : \`${res.messageId}\`\n`
  text += `ID Length : \`${res.idLength}\`\n`
  text += `Data Source : \`${res.dataSource}\`\n`
  text += `Total Bobot : \`${res.totalBobot} Poin\`\n`
  text += `Keyakinan : ${res.keyakinan}\n\n`
  text += `Analisis: ${res.analisis}\n\n`
  text += `_${res.indikator}_`
  return text
}

/**
 * Format Output Contoh 1 (.isbot - Model 4-Pillar Verification)
 */
export function formatIsBot2(res) {
  const senderNumber = res.sender ? res.sender.split('@')[0].split(':')[0] : 'User'
  const senderDisplay = `@${senderNumber}`

  let text = '*「 ISBOT CHECKER 」*\n\n'
  text += '*Target*\n'
  text += `- Sender : ${senderDisplay}\n`
  text += `- Platform : ${res.device}\n`
  text += `- Device Status : ${res.deviceStatus}\n`
  text += `- Device ID : ${res.deviceId}\n`
  text += `- Message Type : ${res.messageType}\n`
  text += `- Message ID : ${res.messageId}\n`
  text += `- ID Length : ${res.idLength}\n\n`

  text += '*Engine*\n'
  text += `- TK Check : ${res.tkCheck}\n`
  text += `- DV Check : ${res.dvCheck}\n`
  text += `- PF Check : ${res.pfCheck}\n`
  text += `- ID Check : ${res.idCheck}\n\n`

  text += '*Detection*\n'
  text += `- isUseDevice : ${res.isUseDevice}\n`
  text += `- isBot : ${res.isBot}\n\n`

  text += '*Verdict*\n'
  text += `${res.verdict}\n\n`
  text += `#${res.messageId}`

  return text
}
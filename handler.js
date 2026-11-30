// handler.js

import chalk from 'chalk'
import { isLidJid, getContentType, unwrapMessage } from 'zapo-js'
import { config } from './settings.js'
import {
  getGroupMetadata,
  getCachedGroupMetadata,
  isAdminInGroup,
  isSuperAdminInGroup
} from './db/groupCache.js'
import { getPnJidByLid, saveOrUpdateContact } from './db/contacts.js'
import { lazy, detectMediaType, getLinkPreviewThumbnail } from './lib/utils.js'

const SPECIAL_TEXT_EXTRACTORS = {
  interactiveResponseMessage(msgContent, fallback) {
    try {
      const nativeFlow = msgContent?.nativeFlowResponseMessage
      if (nativeFlow?.paramsJson) {
        const params = typeof nativeFlow.paramsJson === 'string'
          ? JSON.parse(nativeFlow.paramsJson)
          : nativeFlow.paramsJson
        return params?.id || params?.selected_id || msgContent?.body?.text || fallback
      }
      return msgContent?.body?.text || nativeFlow?.name || fallback
    } catch {
      return msgContent?.body?.text || msgContent?.nativeFlowResponseMessage?.name || fallback
    }
  },
  templateButtonReplyMessage(msgContent, fallback) {
    return msgContent?.selectedId || msgContent?.selectedDisplayText || fallback
  },
  buttonsResponseMessage(msgContent, fallback) {
    return msgContent?.selectedButtonId || msgContent?.selectedDisplayText || fallback
  },
  listResponseMessage(msgContent, fallback) {
    return msgContent?.singleSelectReply?.selectedRowId || msgContent?.title || fallback
  }
}

const OWNER_NUMBER = String(config.owner || '').replace(/\D/g, '')

// Prefetch link preview thumbnail di background agar respon pertama instan
if (config.linkPreview?.enabled !== false && config.linkPreview?.thumbUrl) {
  getLinkPreviewThumbnail(config.linkPreview.thumbUrl).catch(() => {})
}

export function normalizeJid(jid) {
  if (!jid) return jid
  const cleaned = String(jid).trim().split('/')[0].replace(/:\d+(?=@)/, '')
  return cleaned.includes('@') ? cleaned : `${cleaned}@s.whatsapp.net`
}

function stripDeviceId(jid) {
  return jid ? String(jid).replace(/:\d+(?=@)/, '') : jid
}

function resolveJidToPn(jid, chatJid = null) {
  const normalized = normalizeJid(jid)
  if (!normalized || !isLidJid(normalized)) return normalized

  const fromContacts = getPnJidByLid(normalized)
  if (fromContacts && !isLidJid(fromContacts)) return fromContacts

  if (chatJid && String(chatJid).endsWith('@g.us')) {
    const meta = getCachedGroupMetadata(chatJid)
    const lidNum = normalized.split('@')[0]
    const participant = meta?.participants?.find((p) => {
      const ids = [p.jid, p.lid, p.id]
        .filter(Boolean)
        .map((v) => String(v).split(':')[0].split('@')[0])
      return ids.includes(lidNum)
    })
    const pnRaw = participant?.phoneNumber || participant?.pn
    const pnNormalized = pnRaw ? normalizeJid(pnRaw) : null
    if (pnNormalized && !isLidJid(pnNormalized)) {
      saveOrUpdateContact({ lidJid: normalized, pnJid: pnNormalized })
      return pnNormalized
    }
  }

  return normalized
}

function isJidFromBot(jid, client) {
  if (!jid) return false
  const normalized = normalizeJid(jid)
  if (normalized === '0@s.whatsapp.net') return true
  const creds = client?.getCredentials?.()
  const botPn = stripDeviceId(creds?.meJid)
  const botLid = stripDeviceId(creds?.meLid)
  const candidates = [botPn, botLid].filter(Boolean)
  if (botLid) {
    const resolved = getPnJidByLid(botLid)
    if (resolved) candidates.push(resolved)
  }
  if (candidates.length === 0) return false
  const resolvedInput = isLidJid(normalized) ? getPnJidByLid(normalized) : normalized
  return candidates.includes(normalized) || candidates.includes(resolvedInput)
}

function getRealSender(key) {
  const candidates = [
    key?.participantAlt,
    key?.participant,
    key?.remoteJidAlt,
    key?.remoteJid
  ].map(normalizeJid).filter(Boolean)

  const pnCandidate = candidates.find((jid) => !isLidJid(jid))
  if (pnCandidate) return pnCandidate

  const lidCandidate = candidates[0]
  return lidCandidate ? resolveJidToPn(lidCandidate, key?.remoteJid) : undefined
}

export function extractIdentityPair(key) {
  const primary = normalizeJid(key?.participant ?? key?.remoteJid)
  const alt = normalizeJid(key?.participantAlt ?? key?.remoteJidAlt)

  if (!primary || !alt) return { lidJid: null, pnJid: null }

  const primaryIsLid = isLidJid(primary)
  return {
    lidJid: primaryIsLid ? primary : alt,
    pnJid: primaryIsLid ? alt : primary
  }
}

export function extractCommand(text, isButtonReply = false) {
  if (!text) return { prefix: '', command: '' }

  const specialMatch = text.match(/^(=>|>|\$)\s*/)
  if (specialMatch) {
    return { prefix: specialMatch[1], command: specialMatch[1] }
  }

  const configuredPrefixes = Array.isArray(config.prefixes) && config.prefixes.length
    ? config.prefixes
    : ['.']
  const sortedPrefixes = [...configuredPrefixes].filter(Boolean).sort((a, b) => b.length - a.length)

  const matchedPrefix =
    sortedPrefixes.find((p) => text.startsWith(p)) ||
    (isButtonReply && text.startsWith('.') ? '.' : null)

  if (matchedPrefix) {
    const command = text.slice(matchedPrefix.length).trim().split(/\s+/)[0]?.toLowerCase() || ''
    return { prefix: matchedPrefix, command }
  }

  const allowNoPrefix = config.noprefix === true || String(config.noprefix).toLowerCase() === 'true'
  if (allowNoPrefix) {
    const firstWord = text.trim().split(/\s+/)[0]?.toLowerCase() || ''
    if (global.plugins?.has(firstWord)) {
      return { prefix: '', command: firstWord }
    }
  }

  return { prefix: '', command: '' }
}

function serializeQuoted(context, chatJid, isGroup, client) {
  if (!context?.quotedMessage) return null

  const qMsg = unwrapMessage(context.quotedMessage) || context.quotedMessage
  const qType = getContentType(qMsg)
  const rawContent = qMsg[qType]
  let quotedSender = resolveJidToPn(context.participant, chatJid)

  const stanzaId = context.stanzaId ?? null
  let rawParticipant = context.participant ?? null
  let originalNode = null

  if (stanzaId && global.crmstore?.loadNode) {
    try {
      originalNode = global.crmstore.loadNode(stanzaId, chatJid) || global.crmstore.loadNode(stanzaId)
      if (originalNode?.attrs?.participant) {
        rawParticipant = originalNode.attrs.participant
      }
    } catch {}
  }

  let quotedSenderDevice = 0
  const quotedDevMatch = String(rawParticipant || '').match(/:(\d+)@/)
  if (quotedDevMatch) {
    quotedSenderDevice = Number(quotedDevMatch[1])
  }

  const quoted = {
    key: {
      id: stanzaId,
      remoteJid: context.remoteJid ?? chatJid ?? null,
      participant: quotedSender ?? null,
      rawParticipant,
      senderDevice: quotedSenderDevice
    },
    id: stanzaId,
    senderDevice: quotedSenderDevice,
    rawParticipant,
    rawNode: originalNode,
    rawMessage: qMsg,
    contextInfo: context,
    sender: quotedSender,
    pushName: originalNode?.attrs?.notify || 'User',
    type: qType
  }

  lazy(quoted, 'fromMe', () =>
    isJidFromBot(quoted.sender, client) ||
    isJidFromBot(quoted.rawParticipant, client) ||
    originalNode?.attrs?.fromMe === 'true'
  )

  Object.defineProperties(quoted, {
    text: {
      get() { return rawContent?.text ?? rawContent?.caption ?? qMsg.conversation ?? null },
      enumerable: true, configurable: true
    },
    mime: {
      get() { return rawContent?.mimetype || '' },
      enumerable: true, configurable: true
    },
    isMedia: {
      get() { return !!this.mime },
      enumerable: true, configurable: true
    },
    mediaType: {
      get() { return detectMediaType(this.mime) },
      enumerable: true, configurable: true
    },
    caption: {
      get() { return rawContent?.caption ?? null },
      enumerable: true, configurable: true
    },
    mentionedJid: {
      get() { return (context?.mentionedJid || []).map((j) => resolveJidToPn(j, chatJid)).filter(Boolean) },
      enumerable: true, configurable: true
    }
  })

  if (isGroup) {
    Object.defineProperty(quoted, 'isAdmin', {
      get() { return isAdminInGroup(chatJid, this.sender) },
      enumerable: true, configurable: true
    })
  }

  quoted.download = async () => client.message.downloadBytes(qMsg)

  return quoted
}

export function serializeMessage(event, client) {
  if (!event?.message) return null

  const realMessage = unwrapMessage(event.message) || event.message
  const messageType = getContentType(realMessage)
  if (!messageType) return null

  const msgContent = realMessage[messageType]
  const sender = getRealSender(event.key)
  const senderNumber = sender.split('@')[0]
  const isOwner = senderNumber === OWNER_NUMBER || event.key?.fromMe === true

  let text =
    realMessage.conversation ??
    realMessage.extendedTextMessage?.text ??
    msgContent?.caption ??
    msgContent?.text ??
    null

  const extractSpecialText = SPECIAL_TEXT_EXTRACTORS[messageType]
  if (extractSpecialText) {
    text = extractSpecialText(msgContent, text)
  }

  const mime = msgContent?.mimetype || ''
  const context =
    realMessage.extendedTextMessage?.contextInfo ??
    msgContent?.contextInfo ??
    event.message?.extendedTextMessage?.contextInfo
  const isButtonReply = Boolean(extractSpecialText)
  const { prefix, command } = extractCommand(text, isButtonReply)

  const rawTimestamp =
    event.timestampSeconds ??
    event.rawNode?.attrs?.t ??
    event.raw?.rawNode?.attrs?.t ??
    event.messageTimestamp
  const messageTimestamp =
    typeof rawTimestamp === 'object' && rawTimestamp !== null
      ? Number(rawTimestamp.low ?? rawTimestamp)
      : Number(rawTimestamp)
  const timestamp = Number.isFinite(messageTimestamp) && messageTimestamp > 0
    ? messageTimestamp
    : Math.floor(Date.now() / 1000)

  const rawParticipant =
    event.rawNode?.attrs?.participant ||
    event.raw?.rawNode?.attrs?.participant ||
    event.key?.rawParticipant ||
    event.key?.participant ||
    null

  const devMatch = String(rawParticipant || '').match(/:(\d+)@/)
  const senderDevice =
    devMatch
      ? Number(devMatch[1])
      : (event.key?.senderDevice !== undefined && event.key?.senderDevice !== null
          ? Number(event.key.senderDevice)
          : 0)

  const m = {
    raw: event,
    rawNode: event.rawNode || event.raw?.rawNode || null,
    key: {
      ...event.key,
      rawParticipant,
      senderDevice
    },
    id: event.key?.id ?? null,
    chat: event.key?.remoteJid ?? null,
    sender,
    rawParticipant,
    senderDevice,
    pushName: event.pushName || 'User',
    isGroup: event.key?.isGroup ?? false,
    isOwner,
    isFromMe: event.key?.fromMe ?? false,
    timestamp,
    timestampSeconds: timestamp,

    type: messageType,
    isButtonReply,
    text,
    body: text,
    isMedia: !!mime,
    mediaType: detectMediaType(mime),
    caption: msgContent?.caption ?? null,

    prefix,
    command,
    rawMentionedJid: context?.mentionedJid || [],
    mentionedJid: (context?.mentionedJid || [])
      .map((j) => resolveJidToPn(j, event.key?.remoteJid))
      .filter(Boolean)
  }

  lazy(m, 'quoted', () => serializeQuoted(context, m.chat, m.isGroup, client))

  m.groupMetadata = (jid = m.chat) => getGroupMetadata(jid, client)

  if (m.isGroup) {
    Object.defineProperties(m, {
      groupName: {
        get() { return getCachedGroupMetadata(this.chat)?.subject || 'Grup' },
        enumerable: true, configurable: true
      },
      participants: {
        get() { return getCachedGroupMetadata(this.chat)?.participants || [] },
        enumerable: true, configurable: true
      },
      isAdmin: {
        get() { return isAdminInGroup(this.chat, this.sender) },
        enumerable: true, configurable: true
      },
      isBotAdmin: {
        get() {
          if (isJidFromBot(this.sender, client)) return true
          const creds = client.getCredentials?.()
          const botPn = stripDeviceId(creds?.meJid)
          const botLid = stripDeviceId(creds?.meLid)
          return isAdminInGroup(this.chat, botPn) || isAdminInGroup(this.chat, botLid)
        },
        enumerable: true, configurable: true
      },
      isOwnerGroup: {
        get() { return isSuperAdminInGroup(this.chat, this.sender) },
        enumerable: true, configurable: true
      }
    })
  }

  m.reply = (content, options = {}) => {
    let payload = content
    if (typeof content === 'string') {
      payload = { conversation: content }
    }

    const mentions = options.mentions || (m.sender ? [m.sender] : [])

    return client.message.send(m.chat, payload, {
      quote: m.raw,
      mentions,
      ...options
    })
  }

  m.react = (emoji) => {
    return client.message.send(m.chat, {
      type: 'reaction',
      emoji,
      target: m.key
    })
  }

  m.getQuotedObj = async () => {
    if (!m.quoted) return null
    const stored = global.crmstore?.loadMessage(m.quoted.id, m.chat)
    if (stored) return stored
    const qMessage = m.raw?.message?.extendedTextMessage?.contextInfo?.quotedMessage
    return {
      key: m.quoted.key,
      message: qMessage || undefined
    }
  }

  m.download = async () => client.message.downloadBytes(event.message)

  return m
}

export function logPesanMasuk(m) {
  const divider = chalk.gray('────────────────────────────────────────────────────')
  const lines = [divider]

  lines.push(`${chalk.cyan('Username    :')} ${chalk.white(m.pushName)}`)
  lines.push(`${chalk.cyan('Nomor       :')} ${chalk.white(m.sender)}`)

  if (m.isGroup) {
    lines.push(`${chalk.cyan('Dari        :')} ${chalk.green(`Grup: ${m.groupName}`)}`)
  } else {
    lines.push(`${chalk.cyan('Dari        :')} ${chalk.green('Private Chat')}`)
  }

  if (m.isOwner) {
    lines.push(`${chalk.cyan('Role        :')} ${chalk.yellow('👑 Owner')}`)
  }

  if (m.quoted) {
    lines.push(`${chalk.yellow('Balasan ke  :')} ${chalk.white(m.quoted.pushName)} [${m.quoted.text || m.quoted.type}]`)
  }

  lines.push(`${chalk.cyan('Pesan       :')} ${chalk.whiteBright(m.text ?? `[${m.type}]`)}`)
  lines.push(divider)

  console.log(lines.join('\n'))
}

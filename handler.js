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
import { getPnJidByLid } from './db/contacts.js'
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
  const cleaned = jid.split('/')[0].split(':')[0]
  return cleaned.includes('@') ? cleaned : `${cleaned}@s.whatsapp.net`
}

function stripDeviceId(jid) {
  return jid ? jid.replace(/:\d+@/, '@') : jid
}

function isJidFromBot(jid, sock) {
  if (!jid) return false
  const creds = sock.getCredentials?.()
  const botPn = stripDeviceId(creds?.meJid)
  const botLid = stripDeviceId(creds?.meLid)
  if (!botPn && !botLid) return false
  const normalized = normalizeJid(jid)
  return normalized === botPn || normalized === botLid
}

function getRealSender(key) {
  let sender
  if (key?.participantAlt) sender = normalizeJid(key.participantAlt)
  else if (key?.participant) sender = normalizeJid(key.participant)
  else sender = normalizeJid(key?.remoteJid)

  if (sender && isLidJid(sender)) {
    return getPnJidByLid(sender)
  }
  return sender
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

export function extractCommand(text) {
  if (!text) return { prefix: '', command: '' }

  const specialMatch = text.match(/^(=>|>|\$)\s*/)
  if (specialMatch) {
    return { prefix: specialMatch[1], command: specialMatch[1] }
  }

  const matchedPrefix = config.prefixes.find((p) => text.startsWith(p))

  if (matchedPrefix) {
    const command = text.slice(matchedPrefix.length).trim().split(/\s+/)[0]?.toLowerCase() || ''
    return { prefix: matchedPrefix, command }
  }

  if (config.noprefix) {
    const command = text.trim().split(/\s+/)[0]?.toLowerCase() || ''
    return { prefix: '', command }
  }

  const firstWord = text.trim().split(/\s+/)[0]?.toLowerCase() || ''
  if (global.plugins?.has(firstWord)) {
    return { prefix: '', command: firstWord }
  }

  return { prefix: '', command: '' }
}

function serializeQuoted(context, chatJid, isGroup, sock) {
  if (!context?.quotedMessage) return null

  const qMsg = unwrapMessage(context.quotedMessage) || context.quotedMessage
  const qType = getContentType(qMsg)
  const rawContent = qMsg[qType]
  let quotedSender = normalizeJid(context.participant)

  if (quotedSender && isLidJid(quotedSender)) {
    quotedSender = getPnJidByLid(quotedSender)
  }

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

  lazy(quoted, 'fromMe', () => isJidFromBot(quoted.sender, sock))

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
      get() { return context?.mentionedJid || [] },
      enumerable: true, configurable: true
    }
  })

  if (isGroup) {
    Object.defineProperty(quoted, 'isAdmin', {
      get() { return isAdminInGroup(chatJid, this.sender) },
      enumerable: true, configurable: true
    })
  }

  quoted.download = async () => sock.message.downloadBytes(qMsg)

  return quoted
}

export function serializeMessage(event, sock) {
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
  const { prefix, command } = extractCommand(text)

  const rawTimestamp =
    event.timestampSeconds ??
    event.messageTimestamp ??
    event.raw?.messageTimestamp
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
    text,
    body: text,
    isMedia: !!mime,
    mediaType: detectMediaType(mime),
    caption: msgContent?.caption ?? null,

    prefix,
    command,
    mentionedJid: context?.mentionedJid || []
  }

  lazy(m, 'quoted', () => serializeQuoted(context, m.chat, m.isGroup, sock))

  m.groupMetadata = (jid = m.chat) => getGroupMetadata(jid, sock)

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
          if (isJidFromBot(this.sender, sock)) return true
          const creds = sock.getCredentials?.()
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

  m.reply = async (content, options = {}) => {
    let payload = content
    const isPlain = options.plain === true
    const isString = typeof content === 'string'
    const isTextObject = content && typeof content === 'object' && typeof content.text === 'string'
    const mentions = options.mentions || (m.sender ? [m.sender] : [])

    if (isPlain) {
      if (isString) {
        payload = { conversation: content }
      }
      const { plain, ...restOptions } = options
      return sock.message.send(m.chat, payload, {
        quote: m.raw,
        mentions,
        ...restOptions
      })
    }

    const lp = config.linkPreview || {}
    const ns = config.newsletter || {}

    if (isString || isTextObject) {
      const text = isString ? content : content.text
      let thumb = null
      if (lp.enabled !== false && lp.thumbUrl) {
        try {
          thumb = await getLinkPreviewThumbnail(lp.thumbUrl)
        } catch {}
      }

      payload = {
        extendedTextMessage: {
          text,
          ...(lp.enabled !== false ? {
            matchedText: lp.linkUrl || 'https://github.com/VenzioLux',
            canonicalUrl: lp.linkUrl || 'https://github.com/VenzioLux',
            title: lp.title || 'Arasbot',
            description: lp.description || '',
            ...(thumb ? { jpegThumbnail: thumb } : {})
          } : {})
        }
      }
    }

    const rawContext = {
      ...(ns.enabled !== false && ns.jid ? {
        forwardedNewsletterMessageInfo: {
          newsletterJid: ns.jid,
          newsletterName: ns.name || config.botName || 'Arasbot',
          serverMessageId: ns.serverMessageId || 1
        }
      } : {}),
      ...(options.contextInfo?.raw || {})
    }

    const { plain, contextInfo, forward, ...restOptions } = options

    return sock.message.send(m.chat, payload, {
      quote: m.raw,
      mentions,
      forward: forward !== undefined ? forward : (ns.enabled !== false && ns.jid ? { score: 1 } : undefined),
      contextInfo: {
        raw: rawContext,
        ...contextInfo
      },
      ...restOptions
    })
  }

  m.react = (emoji) => {
    return sock.message.send(m.chat, {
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

  m.download = async () => sock.message.downloadBytes(event.message)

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

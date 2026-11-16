/**
 * Do not remove this watermark.
 *
 * NIXCODE - Advanced WhatsApp Send Private Relay (Adapted for Arasbot / Zapo-js & Baileys)
 *
 * Original runtime: Baileys (@whiskeysockets/baileys)
 * Adapted engine: Dual-compatible with zapo-js and @whiskeysockets/baileys
 *
 * Created by Nixel
 * WhatsApp: wa.me/6285188349341
 * Channel: https://whatsapp.com/channel/0029VbCV1ck8fewpdNb2TY2k
 *
 * Copyright (c) 2026 Nixel
 *
 * Permission is granted to use and modify this library
 * for personal or commercial projects.
 */

'use strict'

import crypto from 'crypto'
import { AsyncLocalStorage } from 'async_hooks'
import {
  proto,
  toUserJid,
  isGroupJid,
  isLidJid,
  isHostedDeviceJid,
  parseJidFull,
  unwrapMessage,
  parseSignalAddressFromJid
} from 'zapo-js'
import { getCachedGroupMetadata, getGroupMetadata } from '../db/groupCache.js'
import { findContact, saveOrUpdateContact } from '../db/contacts.js'
import { db as crmDb } from './crmstore.js'

import { createRequire } from 'module'

const MAX_JID_CACHE = 400
const lidPnCache = new Map() // Bounded LRU: jid -> { lidJid, pnJid }

function getCachedIdentity(jid) {
  if (!jid || !lidPnCache.has(jid)) return null
  const val = lidPnCache.get(jid)
  lidPnCache.delete(jid)
  lidPnCache.set(jid, val)
  return val
}

function setCachedIdentity(lidJid, pnJid) {
  const cleanLid = lidJid ? toUserJid(lidJid) : null
  const cleanPn = pnJid ? toUserJid(pnJid) : null
  if (!cleanLid || !cleanPn) return
  const pair = { lidJid: cleanLid, pnJid: cleanPn }
  for (const key of [cleanLid, cleanPn]) {
    if (lidPnCache.has(key)) lidPnCache.delete(key)
    lidPnCache.set(key, pair)
  }
  while (lidPnCache.size > MAX_JID_CACHE) {
    lidPnCache.delete(lidPnCache.keys().next().value)
  }
}

let stmtFindNodeByUser = null
function lookupPairFromCrmDb(userDigits) {
  if (!userDigits || !crmDb) return null
  try {
    if (!stmtFindNodeByUser) {
      stmtFindNodeByUser = crmDb.prepare(
        "SELECT data FROM nodes WHERE (data LIKE ? AND data LIKE '%participant%') ORDER BY rowid DESC LIMIT 5"
      )
    }
    const rows = stmtFindNodeByUser.all(`%${userDigits}%`)
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.data)
        const part = parsed.attrs?.participant
        const partPn = parsed.attrs?.participant_pn
        const candLid = part && isLidJid(part) ? toUserJid(part) : null
        const candPn = partPn && !isLidJid(partPn) ? toUserJid(partPn) : (part && !isLidJid(part) ? toUserJid(part) : null)
        if (candLid && candPn) {
          setCachedIdentity(candLid, candPn)
          try { saveOrUpdateContact({ lidJid: candLid, pnJid: candPn }) } catch {}
          return { lidJid: candLid, pnJid: candPn }
        }
        if (candLid || candPn) {
          return { lidJid: candLid, pnJid: candPn }
        }
      } catch {}
    }
  } catch {}
  return null
}

const require = createRequire(import.meta.url)
let xeddsaSign = null
try {
  const zapoCrypto = require('zapo-js/dist/crypto/index.js')
  xeddsaSign = zapoCrypto.xeddsaSign
} catch {
  try {
    const zapoCrypto = require('../node_modules/zapo-js/dist/crypto/index.js')
    xeddsaSign = zapoCrypto.xeddsaSign
  } catch {}
}

// ─────────────────────────────────────────────────────────────
// COMPATIBILITY HELPERS (Replaces Baileys & Boom dependencies)
// ─────────────────────────────────────────────────────────────

export class Boom extends Error {
  constructor(message, options = {}) {
    super(message)
    this.name = 'Boom'
    this.data = options.data
    this.isBoom = true
  }
}

export function jidDecode(jid) {
  if (!jid || typeof jid !== 'string') return null
  const parsed = parseJidFull(jid)
  if (!parsed?.address) return null
  return {
    user: parsed.address.user,
    server: parsed.address.server,
    device: parsed.address.device !== undefined ? parsed.address.device : 0
  }
}

export function jidEncode(user, server, device = 0) {
  if (device) return `${user}:${device}@${server}`
  return `${user}@${server}`
}

export function isLidUser(jid) {
  return typeof jid === 'string' && jid.endsWith('@lid')
}

export function isHostedLidUser(jid) {
  return isHostedDeviceJid(jid)
}

export function isHostedPnUser(jid) {
  return isHostedDeviceJid(jid)
}

export function generateMessageIDV2(userId = '') {
  return '3EB0' + crypto.randomBytes(9).toString('hex').toUpperCase()
}

export function generateParticipantHashV2(participants = []) {
  return crypto
    .createHash('sha256')
    .update([...participants].sort().join(''))
    .digest('base64')
    .substring(0, 6)
}

export function encodeWAMessage(message) {
  return Buffer.from(proto.Message.encode(message).finish())
}

export function encodeNewsletterMessage(message) {
  return Buffer.from(proto.Message.encode(message).finish())
}

export function encodeSignedDeviceIdentity(account = {}, includeIdentity = true) {
  try {
    return Buffer.from(proto.ADVSignedDeviceIdentity.encode(account).finish())
  } catch {
    return Buffer.alloc(0)
  }
}

export function normalizeMessageContent(content) {
  if (!content) return undefined
  return unwrapMessage(content) || content
}

export const Curve = {
  generateKeyPair() {
    const kp = crypto.generateKeyPairSync('x25519')
    const rawPub = kp.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)
    const rawPriv = kp.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32)
    return {
      public: rawPub,
      private: rawPriv
    }
  },
  async sign(privateKey, message) {
    return xeddsaSign(privateKey, message)
  }
}

// ─────────────────────────────────────────────────────────────
// NIXCODE CORE CRYPTO & VARINT ROUTINES
// ─────────────────────────────────────────────────────────────

export function encodeVarint(value) {
  const bytes = []
  while (value >= 128) {
    bytes.push((value & 127) | 128)
    value >>>= 7
  }
  bytes.push(value)
  return Buffer.from(bytes)
}

export function generateSigningKeyPair() {
  const keys = Curve.generateKeyPair()
  const pubBuffer = Buffer.concat([Buffer.from([0x05]), Buffer.from(keys.public)])
  return { privateKey: Buffer.from(keys.private), publicKey: pubBuffer }
}

export function getMessageKey(seed) {
  const messageKey = crypto.createHmac('sha256', seed).update(Buffer.from([0x01])).digest()
  const salt = Buffer.alloc(32, 0)
  const info = Buffer.from('WhisperGroup')
  const prk = crypto.createHmac('sha256', salt).update(messageKey).digest()
  const t1 = crypto.createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([0x01])])).digest()
  const t2 = crypto.createHmac('sha256', prk).update(Buffer.concat([t1, info, Buffer.from([0x02])])).digest()
  const okm = Buffer.concat([t1, t2])
  const iv = okm.slice(0, 16)
  const cipherKey = okm.slice(16, 48)
  return { iv, cipherKey }
}

export function deriveReportingTag(message, msgId, remoteJid) {
  if (!message.messageContextInfo) message.messageContextInfo = {}
  if (!Buffer.isBuffer(message.messageContextInfo.messageSecret) || message.messageContextInfo.messageSecret.length !== 32) {
    message.messageContextInfo.messageSecret = crypto.randomBytes(32)
  }
  const seed = message.messageContextInfo.messageSecret
  const payload = Buffer.from(proto.Message.encode(message).finish())
  const salt = Buffer.alloc(32, 0)
  const info = Buffer.concat([
    Buffer.from(msgId, 'utf8'),
    Buffer.from(remoteJid, 'utf8'),
    Buffer.from(remoteJid, 'utf8'),
    Buffer.from('Report Token', 'utf8')
  ])
  const prk = crypto.createHmac('sha256', salt).update(seed).digest()
  const t1 = crypto.createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([0x01])])).digest()
  const mac = crypto.createHmac('sha256', t1).update(payload).digest()

  const iv = Buffer.from([0x7a, 0x3b, 0x91, 0xc4, 0x2e, 0x1f, 0xd0, 0x63])
  const vec = Buffer.from([0x29, 0x6b, 0xc3, 0x8a, 0x67, 0x47, 0x95, 0x2f, 0x2c, 0x0a])
  const nonce = mac.subarray(0, 4)
  const stream = crypto.createHmac('sha256', iv).update(nonce).digest()

  const raw = Buffer.alloc(10)
  for (let i = 0; i < 10; i++) {
    raw[i] = vec[i] ^ iv[i & 7]
  }

  const sig = crypto.createHmac('sha256', iv).update(Buffer.concat([nonce, raw])).digest().subarray(0, 2)
  const block = Buffer.concat([raw, sig])

  for (let i = 0; i < 12; i++) {
    block[i] ^= stream[i]
  }

  return Buffer.concat([nonce, block])
}

export async function encryptGroupMessage(plaintext, chainSeed, privateKeyObject, keyId) {
  const iteration = 0
  const { iv, cipherKey } = getMessageKey(chainSeed)
  const cipher = crypto.createCipheriv('aes-256-cbc', cipherKey, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const idBuf = Buffer.concat([Buffer.from([0x08]), encodeVarint(keyId)])
  const iterBuf = Buffer.concat([Buffer.from([0x10]), encodeVarint(iteration)])
  const cipherBuf = Buffer.concat([Buffer.from([0x1A]), encodeVarint(ciphertext.length), ciphertext])
  const messageProto = Buffer.concat([idBuf, iterBuf, cipherBuf])
  const messageToSign = Buffer.concat([Buffer.from([0x33]), messageProto])
  const signature = await Curve.sign(privateKeyObject, messageToSign)
  return Buffer.concat([messageToSign, Buffer.from(signature)])
}

export function createSKDM(keyId, iteration, chainSeed, signingPubKey) {
  const idBuf = Buffer.concat([Buffer.from([0x08]), encodeVarint(keyId)])
  const iterBuf = Buffer.concat([Buffer.from([0x10]), encodeVarint(iteration)])
  const chainBuf = Buffer.concat([Buffer.from([0x1A]), encodeVarint(chainSeed.length), chainSeed])
  const signBuf = Buffer.concat([Buffer.from([0x22]), encodeVarint(signingPubKey.length), signingPubKey])
  const message = Buffer.concat([idBuf, iterBuf, chainBuf, signBuf])
  return Buffer.concat([Buffer.from([0x33]), message])
}

export const getMessageType = (message) => {
  const normalizedMessage = normalizeMessageContent(message)
  if (!normalizedMessage) return 'text'
  if (normalizedMessage.reactionMessage || normalizedMessage.encReactionMessage) return 'reaction'
  if (
    normalizedMessage.pollCreationMessage ||
    normalizedMessage.pollCreationMessageV2 ||
    normalizedMessage.pollCreationMessageV3 ||
    normalizedMessage.pollUpdateMessage
  ) return 'poll'
  if (normalizedMessage.eventMessage) return 'event'
  if (getMediaType(normalizedMessage) !== '') return 'media'
  return 'text'
}

export const getMediaType = (message) => {
  if (!message) return ''
  if (message.imageMessage) return 'image'
  if (message.videoMessage) return message.videoMessage.gifPlayback ? 'gif' : 'video'
  if (message.audioMessage) return message.audioMessage.ptt ? 'ptt' : 'audio'
  if (message.contactMessage) return 'vcard'
  if (message.documentMessage) return 'document'
  if (message.contactsArrayMessage) return 'contact_array'
  if (message.liveLocationMessage) return 'livelocation'
  if (message.stickerMessage) return 'sticker'
  if (message.listMessage) return 'list'
  if (message.listResponseMessage) return 'list_response'
  if (message.buttonsResponseMessage) return 'buttons_response'
  if (message.orderMessage) return 'order'
  if (message.productMessage) return 'product'
  if (message.interactiveResponseMessage) return 'native_flow_response'
  if (message.groupInviteMessage) return 'url'
  return ''
}

// ─────────────────────────────────────────────────────────────
// HIGH-LEVEL TARGET RESOLVER (PN, LID, and Self devices)
// ─────────────────────────────────────────────────────────────

export async function resolveTargetUserJids(sock, groupJid, targets, includeSelf = true) {
  const result = new Set()
  const targetList = Array.isArray(targets) ? targets : [targets]

  let groupMeta = groupJid ? getCachedGroupMetadata(groupJid) : null
  const getMeta = async () => {
    if (!groupMeta && groupJid && sock) {
      try {
        groupMeta = await getGroupMetadata(groupJid, sock)
      } catch {}
    }
    return groupMeta
  }

  for (const rawTarget of targetList) {
    if (!rawTarget) continue
    const target = String(rawTarget).trim()
    const normalized = toUserJid(target)
    const cleanUser = target.split('@')[0].split(':')[0]

    result.add(normalized)

    // 1. Fast path: bounded LRU cache
    const cached = getCachedIdentity(normalized)
    if (cached) {
      if (cached.pnJid) result.add(cached.pnJid)
      if (cached.lidJid) result.add(cached.lidJid)
      continue
    }

    // 2. Cek database kontak lokal (LID <-> PN mapping)
    let foundPair = false
    try {
      const c = findContact(normalized)
      if (c?.pn_jid && c?.lid_jid) {
        setCachedIdentity(c.lid_jid, c.pn_jid)
        result.add(toUserJid(c.pn_jid))
        result.add(toUserJid(c.lid_jid))
        foundPair = true
      } else {
        if (c?.pn_jid) result.add(toUserJid(c.pn_jid))
        if (c?.lid_jid) result.add(toUserJid(c.lid_jid))
      }
    } catch {}

    // 3. Cek metadata grup (cache terlebih dahulu, baru fetch bila belum ada)
    if (!foundPair) {
      const meta = await getMeta()
      const participants = meta?.participants || []
      for (const p of participants) {
        const pId = p.id || p.jid || ''
        const pLid = p.lid || ''
        const pPn = p.pn || p.phoneNumber || ''

        const match =
          (pId && pId.startsWith(cleanUser)) ||
          (pLid && pLid.startsWith(cleanUser)) ||
          (pPn && pPn.startsWith(cleanUser))

        if (match) {
          let resolvedPn = null
          let resolvedLid = null
          for (const cand of [pId, pLid, pPn]) {
            if (!cand) continue
            const full = cand.includes('@') ? toUserJid(cand) : toUserJid(`${cand}@s.whatsapp.net`)
            result.add(full)
            if (isLidJid(full)) resolvedLid = full
            else resolvedPn = full
          }
          if (resolvedLid && resolvedPn) {
            setCachedIdentity(resolvedLid, resolvedPn)
            try { saveOrUpdateContact({ lidJid: resolvedLid, pnJid: resolvedPn }) } catch {}
            foundPair = true
          }
          break
        }
      }
    }

    // 4. Cek signalDeviceSync
    if (!foundPair) {
      try {
        const pair = await sock.deps?.signalDeviceSync?.resolveUserJidPair(normalized)
        if (pair?.pnJid) result.add(toUserJid(pair.pnJid))
        if (pair?.lidJid) result.add(toUserJid(pair.lidJid))
        if (pair?.pnJid && pair?.lidJid) {
          setCachedIdentity(pair.lidJid, pair.pnJid)
          foundPair = true
        }
      } catch {}
    }

    // 5. Fallback terakhir: singleton crmDb (tanpa buka koneksi baru!)
    if (!foundPair) {
      const crmPair = lookupPairFromCrmDb(cleanUser)
      if (crmPair?.pnJid) result.add(crmPair.pnJid)
      if (crmPair?.lidJid) result.add(crmPair.lidJid)
    }
  }

  if (includeSelf) {
    try {
      const creds =
        sock.deps?.authClient?.getCurrentCredentials?.() ||
        sock.deps?.getCurrentCredentials?.() ||
        sock.authState?.creds?.me
      if (creds?.meJid) result.add(toUserJid(creds.meJid))
      if (creds?.meLid) result.add(toUserJid(creds.meLid))
      if (creds?.id) result.add(toUserJid(creds.id))
      if (creds?.lid) result.add(toUserJid(creds.lid))
    } catch {}
  }

  return Array.from(result)
}

// ─────────────────────────────────────────────────────────────
// TARGET SANITIZER FOR ADDRESSING MODE (PN vs LID)
// ─────────────────────────────────────────────────────────────

/**
 * Memastikan setiap JID di dalam targets strictly sesuai dengan addressingMode grup.
 * Di grup LID: Semua target wajib berupa @lid (PN otomatis dikonversi ke LID).
 * Di grup PN : Semua target wajib berupa @s.whatsapp.net (LID otomatis dikonversi ke PN).
 * Hal ini mutlak diperlukan agar WhatsApp server tidak me-reject stanza dengan error 421 (STALE_GROUP_ADDRESSING_MODE).
 */
export async function sanitizeTargetsForAddressingMode(sock, targets, addressingMode, groupJid) {
  const sanitized = new Set()
  const rawList = Array.isArray(targets) ? targets : [targets]

  let groupMeta = groupJid ? getCachedGroupMetadata(groupJid) : null
  const getMeta = async () => {
    if (!groupMeta && groupJid && sock) {
      try {
        groupMeta = await getGroupMetadata(groupJid, sock)
      } catch {}
    }
    return groupMeta
  }

  const creds =
    sock?.deps?.authClient?.getCurrentCredentials?.() ||
    sock?.deps?.getCurrentCredentials?.() ||
    sock?.authState?.creds?.me

  const mePn = creds?.meJid ? toUserJid(creds.meJid) : null
  const meLid = creds?.meLid ? toUserJid(creds.meLid) : null

  for (const raw of rawList) {
    if (!raw) continue
    const jid = toUserJid(raw)
    const isLid = isLidJid(jid)

    // Cek apakah ini adalah JID bot sendiri
    const isSelf = (mePn && jid === mePn) || (meLid && jid === meLid)
    if (isSelf) {
      if (addressingMode === 'lid' && meLid) {
        sanitized.add(meLid)
      } else if (addressingMode === 'pn' && mePn) {
        sanitized.add(mePn)
      }
      continue
    }

    if (addressingMode === 'lid') {
      if (isLid) {
        sanitized.add(jid)
        continue
      }

      // Target adalah PN (@s.whatsapp.net), resolve ke LID (@lid)
      let resolvedLid = getCachedIdentity(jid)?.lidJid || null

      // 1. Cek database kontak
      if (!resolvedLid) {
        try {
          const c = findContact(jid)
          if (c?.lid_jid) {
            resolvedLid = toUserJid(c.lid_jid)
            setCachedIdentity(resolvedLid, jid)
          }
        } catch {}
      }

      // 2. Cek metadata grup (participants)
      if (!resolvedLid) {
        const meta = await getMeta()
        const cleanUser = jid.split('@')[0]
        const p = meta?.participants?.find((item) => {
          const pPn = item.phoneNumber || item.pn || ''
          const pId = item.id || item.jid || ''
          return pPn === jid || pPn.startsWith(cleanUser) || pId === jid || pId.startsWith(cleanUser)
        })
        if (p?.lid) resolvedLid = toUserJid(p.lid)
        else if (p?.id && isLidJid(p.id)) resolvedLid = toUserJid(p.id)
        else if (p?.jid && isLidJid(p.jid)) resolvedLid = toUserJid(p.jid)
        if (resolvedLid) setCachedIdentity(resolvedLid, jid)
      }

      // 3. Cek signalDeviceSync
      const sds = sock?.deps?.signalDeviceSync
      if (!resolvedLid && sds?.resolveUserJidPair) {
        try {
          const pair = await sds.resolveUserJidPair(jid)
          if (pair?.lidJid) {
            resolvedLid = toUserJid(pair.lidJid)
            setCachedIdentity(resolvedLid, jid)
          }
        } catch {}
      }

      // 4. Fallback singleton crmDb
      if (!resolvedLid) {
        resolvedLid = lookupPairFromCrmDb(jid.split('@')[0])?.lidJid || null
      }

      if (resolvedLid) {
        sanitized.add(resolvedLid)
      } else {
        console.warn(`[sPR] Peringatan: Target ${jid} tidak dapat di-resolve ke LID di grup mode LID. JID PN diabaikan agar terhindar dari NACK 421.`)
      }
    } else {
      // addressingMode === 'pn'
      if (!isLid) {
        sanitized.add(jid)
        continue
      }

      // Target adalah LID (@lid), resolve ke PN (@s.whatsapp.net)
      let resolvedPn = getCachedIdentity(jid)?.pnJid || null

      // 1. Cek database kontak
      if (!resolvedPn) {
        try {
          const c = findContact(jid)
          if (c?.pn_jid) {
            resolvedPn = toUserJid(c.pn_jid)
            setCachedIdentity(jid, resolvedPn)
          }
        } catch {}
      }

      // 2. Cek metadata grup (participants)
      if (!resolvedPn) {
        const meta = await getMeta()
        const p = meta?.participants?.find((item) => {
          const pLid = item.lid || ''
          const pId = item.id || item.jid || ''
          return pLid === jid || pId === jid
        })
        if (p?.phoneNumber) resolvedPn = toUserJid(p.phoneNumber)
        else if (p?.pn) resolvedPn = toUserJid(p.pn)
        else if (p?.id && !isLidJid(p.id)) resolvedPn = toUserJid(p.id)
        else if (p?.jid && !isLidJid(p.jid)) resolvedPn = toUserJid(p.jid)
        if (resolvedPn) setCachedIdentity(jid, resolvedPn)
      }

      // 3. Cek signalDeviceSync
      const sds = sock?.deps?.signalDeviceSync
      if (!resolvedPn && sds?.resolveUserJidPair) {
        try {
          const pair = await sds.resolveUserJidPair(jid)
          if (pair?.pnJid) {
            resolvedPn = toUserJid(pair.pnJid)
            setCachedIdentity(jid, resolvedPn)
          }
        } catch {}
      }

      // 4. Fallback singleton crmDb
      if (!resolvedPn) {
        resolvedPn = lookupPairFromCrmDb(jid.split('@')[0])?.pnJid || null
      }

      if (resolvedPn) {
        sanitized.add(resolvedPn)
      } else {
        console.warn(`[sPR] Peringatan: Target LID ${jid} tidak dapat di-resolve ke PN di grup mode PN. JID LID diabaikan agar terhindar dari NACK 421.`)
      }
    }
  }

  return Array.from(sanitized)
}

// ─────────────────────────────────────────────────────────────
// DISPATCH HOOK FOR ZAPO-JS CLIENT
// ─────────────────────────────────────────────────────────────

const groupRelayLocks = new Map()
const relayLockScope = new AsyncLocalStorage()

async function withGroupRelayLock(groupJid, fn) {
  const held = relayLockScope.getStore()
  if (held && held.has(groupJid)) {
    return fn()
  }

  const prev = groupRelayLocks.get(groupJid) || Promise.resolve()
  let resolveNext
  const next = new Promise((r) => { resolveNext = r })
  groupRelayLocks.set(groupJid, next)

  try {
    await prev
  } catch {}

  const nextSet = new Set(held || [])
  nextSet.add(groupJid)

  try {
    return await relayLockScope.run(nextSet, fn)
  } finally {
    resolveNext()
    if (groupRelayLocks.get(groupJid) === next) {
      groupRelayLocks.delete(groupJid)
    }
  }
}

export function installSelectiveGroupRelay(sock) {
  const md = sock?.deps?.messageDispatch
  if (!md || md._selectiveRelayInstalled) return
  md._selectiveRelayInstalled = true

  const gmc = md.deps.groupMetadataCache
  const retryTracker = md.deps.retryTracker
  const originalPublish = md.publishGroupSenderKeyMessage.bind(md)
  const originalResolveParticipants = gmc.resolveParticipantUsers.bind(gmc)
  const originalRefreshParticipants = gmc.refreshParticipantUsers.bind(gmc)
  const originalTrack = retryTracker?.track?.bind(retryTracker)

  // Peta override terisolasi per-groupJid agar tidak pernah membocori grup lain saat paralel
  const activeTargetOverrides = new Map()
  const activeRetryScopes = new Map()

  gmc.resolveParticipantUsers = async (reqGroupJid, ...rest) => {
    if (activeTargetOverrides.has(reqGroupJid)) {
      return activeTargetOverrides.get(reqGroupJid)
    }
    return originalResolveParticipants(reqGroupJid, ...rest)
  }

  gmc.refreshParticipantUsers = async (reqGroupJid, ...rest) => {
    if (activeTargetOverrides.has(reqGroupJid)) {
      return activeTargetOverrides.get(reqGroupJid)
    }
    return originalRefreshParticipants(reqGroupJid, ...rest)
  }

  if (retryTracker && originalTrack) {
    retryTracker.track = async (hint, publish) => {
      if (hint?.toJid && activeRetryScopes.has(hint.toJid)) {
        hint.eligibleRequesterDeviceJids = activeRetryScopes.get(hint.toJid)
      }
      return originalTrack(hint, publish)
    }
  }

  md.publishGroupSenderKeyMessage = async function (groupJid, envelope, retryContext = {}) {
    const held = relayLockScope.getStore()
    if (held && held.has(groupJid)) {
      return originalPublish(groupJid, envelope, retryContext)
    }

    return withGroupRelayLock(groupJid, async () => {
      const selectiveTargets = envelope.sendOptions?.selectiveTargets

      // Pesan normal ikut antrean per-groupJid agar tidak bentrok dengan window swap key selektif di grup yg sama
      if (!selectiveTargets || !Array.isArray(selectiveTargets) || selectiveTargets.length === 0) {
        return originalPublish(groupJid, envelope, retryContext)
      }

      const meJid = this.requireCurrentMeJid('sendMessage')
      const allGroupParticipants = await originalResolveParticipants(groupJid).catch(() => [])

      // Tentukan addressing mode kanonikal grup
      let addressingMode = retryContext.forceAddressingMode
      if (!addressingMode) {
        const meta = getCachedGroupMetadata(groupJid) || (await getGroupMetadata(groupJid, sock).catch(() => null))
        if (meta?.addressingMode) addressingMode = meta.addressingMode
      }
      if (!addressingMode && allGroupParticipants.length > 0) {
        addressingMode = this.resolveGroupAddressingMode(allGroupParticipants, groupJid)
      }
      if (!addressingMode) {
        for (const t of selectiveTargets) {
          if (isLidJid(t)) {
            addressingMode = 'lid'
            break
          }
        }
      }
      if (!addressingMode) {
        addressingMode = 'lid'
      }

      // Filter target agar SEMUA recipient strictly sesuai dengan addressingMode grup
      const sanitizedSelectiveTargets = await sanitizeTargetsForAddressingMode(
        sock,
        selectiveTargets,
        addressingMode,
        groupJid
      )

      if (sanitizedSelectiveTargets.length === 0) {
        console.warn(`[SEND PRIVATE RELAY] Tidak ada target yang cocok dengan mode ${addressingMode}, fallback ke publish normal`)
        return originalPublish(groupJid, envelope, retryContext)
      }

      const skStore = this.deps.senderKeyManager?.store
      const senderJid = this.resolveSenderForAddressingMode(addressingMode, meJid)
      const sender = parseSignalAddressFromJid(senderJid)

      // Snapshot sender key grup normal agar bisa dipulihkan tanpa memaksa seluruh grup re-key
      const previousNormalKeys = []
      const snapshotKey = async (sAddr) => {
        if (!skStore?.getDeviceSenderKey) return
        try {
          const rec = await skStore.getDeviceSenderKey(groupJid, sAddr)
          if (rec?.signingPrivateKey) previousNormalKeys.push({ ...rec })
        } catch {}
      }
      await snapshotKey(sender)

      // Hapus sender key sementara agar pengiriman selektif wajib membuat ephemeral keyId khusus target
      try {
        await skStore?.deleteDeviceSenderKey?.(sender, groupJid)
      } catch {}

      const originalDecryptFail = envelope.decryptFail
      envelope.decryptFail = 'hide'
      if (envelope.sendOptions?.additionalAttributes?.['decrypt-fail']) {
        delete envelope.sendOptions.additionalAttributes['decrypt-fail']
      }

      envelope.sendOptions = envelope.sendOptions || {}
      envelope.sendOptions.additionalAttributes = {
        ...(envelope.sendOptions.additionalAttributes || {}),
        addressing_mode: addressingMode
      }

      activeTargetOverrides.set(groupJid, sanitizedSelectiveTargets)
      activeRetryScopes.set(groupJid, sanitizedSelectiveTargets)

      const usedSenders = [sender]
      try {
        return await originalPublish(groupJid, envelope, {
          ...retryContext,
          retried: true,
          forceAddressingMode: addressingMode
        })
      } catch (err) {
        const errMsg = String(err?.message || err)
        if (errMsg.includes('421') || errMsg.includes('STALE_GROUP_ADDRESSING_MODE')) {
          const fallbackMode = addressingMode === 'lid' ? 'pn' : 'lid'
          console.warn(`[SEND PRIVATE RELAY] NACK 421 terdeteksi, mencoba ulang dengan mode ${fallbackMode}...`)

          try {
            await skStore?.deleteDeviceSenderKey?.(sender, groupJid)
          } catch {}

          const fallbackSenderJid = this.resolveSenderForAddressingMode(fallbackMode, meJid)
          const fallbackSender = parseSignalAddressFromJid(fallbackSenderJid)
          usedSenders.push(fallbackSender)
          await snapshotKey(fallbackSender)

          try {
            await skStore?.deleteDeviceSenderKey?.(fallbackSender, groupJid)
          } catch {}

          const fallbackTargets = await sanitizeTargetsForAddressingMode(
            sock,
            selectiveTargets,
            fallbackMode,
            groupJid
          )
          if (fallbackTargets.length > 0) {
            activeTargetOverrides.set(groupJid, fallbackTargets)
            activeRetryScopes.set(groupJid, fallbackTargets)
          }

          envelope.sendOptions.additionalAttributes.addressing_mode = fallbackMode

          return await originalPublish(groupJid, envelope, {
            ...retryContext,
            retried: true,
            forceAddressingMode: fallbackMode
          })
        }
        throw err
      } finally {
        activeTargetOverrides.delete(groupJid)
        activeRetryScopes.delete(groupJid)
        envelope.decryptFail = originalDecryptFail

        // Hapus ephemeral key & pulihkan key normal grup agar member lain tidak kehilangan key publik grup
        for (const sAddr of usedSenders) {
          try {
            await skStore?.deleteDeviceSenderKey?.(sAddr, groupJid)
          } catch {}
        }
        for (const rec of previousNormalKeys) {
          try {
            if (skStore?.upsertSenderKey) await skStore.upsertSenderKey(rec)
          } catch {}
        }
      }
    })
  }
}

// ─────────────────────────────────────────────────────────────
// CONVENIENCE HELPER FOR HIGH-LEVEL SENDING
// ─────────────────────────────────────────────────────────────

export async function prepareSelectiveOptions(sock, groupJid, targets, options = {}) {
  if (!isGroupJid(groupJid)) {
    return { ...options }
  }

  installSelectiveGroupRelay(sock)
  const targetList = Array.isArray(targets) ? targets : [targets]
  const selectiveTargets = await resolveTargetUserJids(
    sock,
    groupJid,
    targetList,
    options.targetMe !== false
  )

  return {
    ...options,
    selectiveTargets,
    hideDecryptFail: true
  }
}

export async function sendSelectiveGroupMessage(sock, groupJid, content, targets, options = {}) {
  if (!isGroupJid(groupJid)) {
    return sock.message.send(groupJid, content, options)
  }

  try {
    const opts = await prepareSelectiveOptions(sock, groupJid, targets, options)
    return await sock.message.send(groupJid, content, opts)
  } catch (err) {
    console.error('[SEND PRIVATE RELAY] Gagal kirim pesan selektif, fallback ke kirim normal:', err?.message || err)
    return sock.message.send(groupJid, content, options)
  }
}

// ─────────────────────────────────────────────────────────────
// NIXCODE sPR (Full Signature & Full Parameter Implementation)
// ─────────────────────────────────────────────────────────────

/**
 * sPR — Advanced WhatsApp Selective Message Delivery Function
 *
 * Supported options:
 * - target: Array of JIDs to filter (e.g. ['628xxx@s.whatsapp.net', '12345@lid'])
 * - mode: 'include' (only targets receive key) | 'exclude' (targets excluded)
 * - deviceMode: 'all' | 'primary' | 'secondary'
 * - targetMe: boolean (whether own device receives message)
 * - hideDecryptFail: boolean (suppresses decryption error prompt on non-targets)
 * - additionalAttributes: object of extra stanza attributes
 * - additionalNodes: array of extra XML nodes
 * - statusJidList: array of status broadcast audience
 */
export async function sPR(
  conn,
  jid,
  message,
  {
    messageId: msgId,
    additionalAttributes,
    useUserDevicesCache,
    useCachedGroupMetadata,
    statusJidList,
    additionalNodes,
    targetMe = true,
    mode = 'include',
    target = [],
    hideDecryptFail = true,
    deviceMode = 'all',
    quote,
    mentions,
    ...extraOptions
  } = {}
) {
  // 1. Zapo-js Engine Execution Path
  if (conn?.deps?.messageDispatch || conn?.message?.send) {
    installSelectiveGroupRelay(conn)

    const isGroup = isGroupJid(jid)
    let selectedTargets = []

    if (isGroup) {
      let groupData = null
      try {
        const { getGroupMetadata } = await import('../db/groupCache.js')
        groupData = await getGroupMetadata(jid, conn)
      } catch {}

      let allParticipants = groupData?.participants?.map((p) => p.id || p.jid || p.lid).filter(Boolean) || []
      if (allParticipants.length === 0 && conn?.deps?.groupMetadataCache?.resolveParticipantUsers) {
        try {
          allParticipants = await conn.deps.groupMetadataCache.resolveParticipantUsers(jid)
        } catch {}
      }
      const targetRules = await resolveTargetUserJids(conn, jid, target, false)
      const targetRuleSet = new Set(targetRules)

      if (mode === 'include') {
        selectedTargets = targetRules
      } else {
        // Exclude mode: everyone except target
        selectedTargets = allParticipants.filter((p) => !targetRuleSet.has(toUserJid(p)))
      }

      if (targetMe !== false) {
        const creds =
          conn.deps?.authClient?.getCurrentCredentials?.() ||
          conn.deps?.getCurrentCredentials?.() ||
          conn.authState?.creds?.me
        if (creds?.meJid) selectedTargets.push(toUserJid(creds.meJid))
        if (creds?.meLid) selectedTargets.push(toUserJid(creds.meLid))
      }
    } else {
      selectedTargets = Array.isArray(target) ? target : [target]
    }

    const opts = {
      ...extraOptions,
      id: msgId,
      selectiveTargets: selectedTargets.length > 0 ? selectedTargets : undefined,
      hideDecryptFail,
      quote,
      mentions,
      additionalAttributes: {
        ...(additionalAttributes || {})
      },
      customNodes: additionalNodes
    }

    // Adapt content object for zapo-js if standard proto.Message was passed
    let contentToSend = message
    if (message && typeof message === 'object' && !message.type) {
      if (message.imageMessage) {
        contentToSend = {
          type: 'image',
          media: message.imageMessage.url || message.imageMessage,
          caption: message.imageMessage.caption
        }
      } else if (message.conversation || message.extendedTextMessage) {
        contentToSend = {
          type: 'text',
          text: message.conversation || message.extendedTextMessage.text
        }
      }
    }

    return conn.message.send(jid, contentToSend, opts)
  }

  // 2. Baileys Engine Execution Path (Direct Stanza / Node Dispatch)
  const meId = conn?.authState?.creds?.me?.id || ''
  const meLid = conn?.authState?.creds?.me?.lid

  const getLidForPn = async (pnJid) => {
    try {
      return await conn.signalRepository?.lidMapping?.getLIDForPN(pnJid)
    } catch {
      return null
    }
  }

  const getPnForLid = async (lidJid) => {
    try {
      return await conn.signalRepository?.lidMapping?.getPNForLID(lidJid)
    } catch {
      return null
    }
  }

  const processFilters = async (list) => {
    const rules = []
    if (!Array.isArray(list)) return rules
    for (const item of list) {
      if (!item) continue
      const decoded = jidDecode(item)
      if (!decoded) continue

      const hasDevice = item.includes(':')
      const targetDevice = hasDevice ? (decoded.device !== undefined ? decoded.device : 0) : null

      rules.push({
        user: decoded.user,
        device: targetDevice,
        server: decoded.server
      })

      if (decoded.server === 's.whatsapp.net') {
        const lidJid = await getLidForPn(item)
        if (lidJid) {
          const lidDecoded = jidDecode(lidJid)
          if (lidDecoded) {
            rules.push({
              user: lidDecoded.user,
              device: targetDevice,
              server: lidDecoded.server
            })
          }
        }
      } else if (decoded.server === 'lid') {
        const pnJid = await getPnForLid(item)
        if (pnJid) {
          const pnDecoded = jidDecode(pnJid)
          if (pnDecoded) {
            rules.push({
              user: pnDecoded.user,
              device: targetDevice,
              server: pnDecoded.server
            })
          }
        }
      }
    }
    return rules
  }

  const parsedTargets = await processFilters(target)

  const isMatch = (targetJid, rules) => {
    const decoded = jidDecode(targetJid)
    if (!decoded) return false
    const targetDevice = decoded.device !== undefined ? decoded.device : 0

    for (const rule of rules) {
      if (rule.user === decoded.user) {
        if (rule.device === null) return true
        if (rule.device === targetDevice) return true
      }
    }
    return false
  }

  let shouldIncludeDeviceIdentity = false
  const statusJid = 'status@broadcast'
  const { user, server } = jidDecode(jid) || {}
  const isNewsletter = server === 'newsletter'
  const isGroup = server === 'g.us'
  const isStatus = jid === statusJid
  const isGroupOrStatus = isGroup || isStatus
  msgId = msgId || generateMessageIDV2(meId)
  useUserDevicesCache = useUserDevicesCache !== false
  useCachedGroupMetadata = useCachedGroupMetadata !== false && !isStatus
  const participants = []
  const destinationJid = !isStatus ? jid : statusJid
  const binaryNodeContent = []
  const devices = []

  const reportingToken = !isNewsletter && !isStatus ? deriveReportingTag(message, msgId, destinationJid) : null
  const meMsg = { deviceSentMessage: { destinationJid, message }, messageContextInfo: message.messageContextInfo }
  const extraAttrs = {}
  const messages = normalizeMessageContent(message)

  if (isNewsletter) {
    const patched = conn.patchMessageBeforeSending ? await conn.patchMessageBeforeSending(message, []) : message
    const bytes = encodeNewsletterMessage(patched)
    binaryNodeContent.push({ tag: 'plaintext', attrs: {}, content: bytes })
    const stanza = {
      tag: 'message',
      attrs: {
        to: jid,
        id: msgId,
        type: getMessageType(message),
        ...(additionalAttributes || {})
      },
      content: binaryNodeContent
    }
    await conn.sendNode?.(stanza)
    return msgId
  }

  if (hideDecryptFail === true) {
    extraAttrs['decrypt-fail'] = 'hide'
  }

  const mediaType = getMediaType(messages)
  if (mediaType) extraAttrs['mediatype'] = mediaType

  if (messages?.pinInChatMessage || messages?.reactionMessage) {
    extraAttrs['decrypt-fail'] = 'hide'
  }

  if (isGroupOrStatus) {
    let groupData = useCachedGroupMetadata && conn.cachedGroupMetadata ? await conn.cachedGroupMetadata(jid) : undefined
    if (!(groupData && Array.isArray(groupData?.participants)) && !isStatus) groupData = await conn.groupMetadata?.(jid)

    if (groupData?.participants && Array.isArray(target)) {
      for (const p of groupData.participants) {
        const pId = p.id || p.jid
        const pLid = p.lid
        const pPn = p.phoneNumber || p.pn
        for (const item of target) {
          if (!item) continue
          const decItem = jidDecode(item)
          if (!decItem) continue
          const hasDevice = item.includes(':')
          const targetDevice = hasDevice ? (decItem.device !== undefined ? decItem.device : 0) : null
          if (
            decItem.user === jidDecode(pId)?.user ||
            (pLid && decItem.user === jidDecode(pLid)?.user) ||
            (pPn && decItem.user === jidDecode(pPn)?.user)
          ) {
            for (const candidate of [pId, pLid, pPn]) {
              const decCand = candidate ? jidDecode(candidate) : null
              if (decCand) {
                parsedTargets.push({
                  user: decCand.user,
                  device: targetDevice,
                  server: decCand.server
                })
              }
            }
          }
        }
      }
    }

    const participantsList = groupData ? groupData.participants.map((p) => p.id || p.jid) : []
    if (groupData?.ephemeralDuration && groupData.ephemeralDuration > 0) {
      additionalAttributes = { ...additionalAttributes, expiration: groupData.ephemeralDuration.toString() }
    }
    if (isStatus && statusJidList) participantsList.push(...statusJidList)
    if (conn.getUSyncDevices) {
      devices.push(...(await conn.getUSyncDevices(participantsList, !!useUserDevicesCache, false)))
    }
    if (isGroup) additionalAttributes = { ...additionalAttributes, addressing_mode: groupData?.addressingMode || 'lid' }

    const patched = conn.patchMessageBeforeSending ? await conn.patchMessageBeforeSending(message) : message
    if (Array.isArray(patched)) throw new Boom('Per-jid patching is not supported in groups')
    const bytes = encodeWAMessage(patched)

    const chainSeed = crypto.randomBytes(32)
    const { privateKey: signingKey, publicKey: signingPubKey } = generateSigningKeyPair()
    const keyId = crypto.randomBytes(4).readUInt32BE(0) & 0x7fffffff

    const skmsg = await encryptGroupMessage(bytes, chainSeed, signingKey, keyId)
    const skdm = createSKDM(keyId, 0, chainSeed, signingPubKey)

    const senderKeyRecipients = []
    const mePnUserDec = jidDecode(meId)
    const meLidUserDec = meLid ? jidDecode(meLid) : null

    for (const device of devices) {
      const deviceJid = device.jid
      const isOwnDevice =
        jidDecode(deviceJid)?.user === mePnUserDec?.user ||
        (meLidUserDec && jidDecode(deviceJid)?.user === meLidUserDec?.user)

      let shouldSendRealKey = true
      if (mode === 'include') {
        shouldSendRealKey = isMatch(deviceJid, parsedTargets)
      } else {
        shouldSendRealKey = !isMatch(deviceJid, parsedTargets)
      }

      if (isOwnDevice && typeof targetMe === 'boolean') {
        shouldSendRealKey = targetMe
      }

      const decDev = jidDecode(deviceJid)
      const dId = decDev?.device !== undefined ? decDev.device : 0
      if (deviceMode === 'primary' && dId !== 0) shouldSendRealKey = false
      if (deviceMode === 'secondary' && dId === 0) shouldSendRealKey = false

      if (shouldSendRealKey && !isHostedLidUser(deviceJid) && !isHostedPnUser(deviceJid) && device.device !== 99) {
        senderKeyRecipients.push(deviceJid)
      }
    }

    const groupParticipantsNodes = []

    if (senderKeyRecipients.length > 0 && conn.createParticipantNodes) {
      await conn.assertSessions?.(senderKeyRecipients)

      const senderKeyMsg = {
        senderKeyDistributionMessage: {
          groupId: destinationJid,
          axolotlSenderKeyDistributionMessage: skdm
        }
      }
      const { nodes: skdmNodes, shouldIncludeDeviceIdentity: s1 } = await conn.createParticipantNodes(
        senderKeyRecipients,
        senderKeyMsg
      )
      shouldIncludeDeviceIdentity = shouldIncludeDeviceIdentity || s1
      groupParticipantsNodes.push(...skdmNodes)
    }

    if (groupParticipantsNodes.length > 0) {
      binaryNodeContent.push({ tag: 'participants', attrs: {}, content: groupParticipantsNodes })
    }

    binaryNodeContent.push({ tag: 'enc', attrs: { v: '2', type: 'skmsg', ...extraAttrs }, content: skmsg })
  } else {
    // Direct DM delivery logic
    let ownId = isLidUser(jid) && meLid ? meLid : meId
    const { user: ownUser } = jidDecode(ownId) || {}
    const targetUserServer = isLidUser(jid) ? 'lid' : 's.whatsapp.net'
    devices.push({ user, device: 0, jid: jidEncode(user, targetUserServer, 0) })
    if (user !== ownUser) {
      const ownUserServer = isLidUser(jid) ? 'lid' : 's.whatsapp.net'
      const ownUserForAddressing = isLidUser(jid) && meLid ? jidDecode(meLid).user : jidDecode(meId).user
      devices.push({ user: ownUserForAddressing, device: 0, jid: jidEncode(ownUserForAddressing, ownUserServer, 0) })
    }
    if (additionalAttributes?.['category'] !== 'peer' && conn.getUSyncDevices) {
      devices.length = 0
      const senderIdentity =
        isLidUser(jid) && meLid
          ? jidEncode(jidDecode(meLid)?.user, 'lid', undefined)
          : jidEncode(jidDecode(meId)?.user, 's.whatsapp.net', undefined)
      devices.push(...(await conn.getUSyncDevices([senderIdentity, jid], true, false)))
    }

    const allRecipients = []
    const meRecipients = []
    const otherRecipients = []
    const mePnUserDec = jidDecode(meId)
    const meLidUserDec = meLid ? jidDecode(meLid) : null

    for (const device of devices) {
      const deviceJid = device.jid
      const isExactSenderDevice = deviceJid === meId || (meLid && deviceJid === meLid)
      if (isExactSenderDevice) continue

      let shouldSend = true
      if (mode === 'include') {
        shouldSend = isMatch(deviceJid, parsedTargets)
      } else {
        shouldSend = !isMatch(deviceJid, parsedTargets)
      }

      const isMe =
        device.user === mePnUserDec?.user ||
        (meLidUserDec && device.user === meLidUserDec?.user)

      if (isMe && typeof targetMe === 'boolean') {
        shouldSend = targetMe
      }

      const decDev = jidDecode(deviceJid)
      const dId = decDev?.device !== undefined ? decDev.device : 0
      if (deviceMode === 'primary' && dId !== 0) shouldSend = false
      if (deviceMode === 'secondary' && dId === 0) shouldSend = false

      if (!shouldSend) continue

      if (isMe) {
        meRecipients.push(deviceJid)
        allRecipients.push(deviceJid)
      } else {
        otherRecipients.push(deviceJid)
        allRecipients.push(deviceJid)
      }
    }

    if (conn.createParticipantNodes) {
      await conn.assertSessions?.(allRecipients)
      const [{ nodes: meNodes, shouldIncludeDeviceIdentity: s1 }, { nodes: otherNodes, shouldIncludeDeviceIdentity: s2 }] =
        await Promise.all([
          conn.createParticipantNodes(meRecipients, meMsg || message, extraAttrs),
          conn.createParticipantNodes(otherRecipients, message, extraAttrs, meMsg)
        ])
      participants.push(...meNodes, ...otherNodes)
      if (meRecipients.length || otherRecipients.length) {
        extraAttrs['phash'] = generateParticipantHashV2([...meRecipients, ...otherRecipients])
      }
      shouldIncludeDeviceIdentity = shouldIncludeDeviceIdentity || s1 || s2
    }
  }

  if (participants.length) {
    if (additionalAttributes?.['category'] === 'peer') {
      const peerNode = participants[0]?.content?.[0]
      if (peerNode) binaryNodeContent.push(peerNode)
    } else {
      binaryNodeContent.push({ tag: 'participants', attrs: {}, content: participants })
    }
  }

  const stanza = {
    tag: 'message',
    attrs: {
      id: msgId,
      to: destinationJid,
      type: getMessageType(message),
      ...(additionalAttributes || {})
    },
    content: binaryNodeContent
  }

  if (shouldIncludeDeviceIdentity && conn?.authState?.creds?.account) {
    stanza.content.push({
      tag: 'device-identity',
      attrs: {},
      content: encodeSignedDeviceIdentity(conn.authState.creds.account, true)
    })
  }

  if (reportingToken && !(additionalNodes && additionalNodes.some((n) => n.tag === 'reporting'))) {
    stanza.content.push({
      tag: 'reporting',
      attrs: {},
      content: [
        {
          tag: 'reporting_token',
          attrs: { v: '2' },
          content: reportingToken
        }
      ]
    })
  }

  if (additionalNodes && additionalNodes.length > 0) {
    stanza.content.push(...additionalNodes)
  }

  if (conn.sendNode) {
    await conn.sendNode(stanza)
  }

  return msgId
}

export const sendPrivateRelay = sPR
export default sPR

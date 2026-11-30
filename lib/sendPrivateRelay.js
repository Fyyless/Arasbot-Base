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

import { AsyncLocalStorage } from 'async_hooks'
import {
  toUserJid,
  isGroupJid,
  isLidJid,
  parseSignalAddressFromJid
} from 'zapo-js'
import { getCachedGroupMetadata, getGroupMetadata } from '../db/groupCache.js'
import { findContact, saveOrUpdateContact } from '../db/contacts.js'
import { db as crmDb } from './crmstore.js'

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

// Pure Zapo-JS selective relay helpers

// ─────────────────────────────────────────────────────────────
// HIGH-LEVEL TARGET RESOLVER (PN, LID, and Self devices)
// ─────────────────────────────────────────────────────────────

export async function resolveTargetUserJids(client, groupJid, targets, includeSelf = true) {
  const result = new Set()
  const targetList = Array.isArray(targets) ? targets : [targets]

  let groupMeta = groupJid ? getCachedGroupMetadata(groupJid) : null
  const getMeta = async () => {
    if (!groupMeta && groupJid && client) {
      try {
        groupMeta = await getGroupMetadata(groupJid, client)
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
        const pair = await client.deps?.signalDeviceSync?.resolveUserJidPair(normalized)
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
        client.getCredentials?.() ||
        client.deps?.authClient?.getCurrentCredentials?.() ||
        client.deps?.getCurrentCredentials?.()
      if (creds?.meJid) result.add(toUserJid(creds.meJid))
      if (creds?.meLid) result.add(toUserJid(creds.meLid))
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
export async function sanitizeTargetsForAddressingMode(client, targets, addressingMode, groupJid) {
  const sanitized = new Set()
  const rawList = Array.isArray(targets) ? targets : [targets]

  let groupMeta = groupJid ? getCachedGroupMetadata(groupJid) : null
  const getMeta = async () => {
    if (!groupMeta && groupJid && client) {
      try {
        groupMeta = await getGroupMetadata(groupJid, client)
      } catch {}
    }
    return groupMeta
  }

  const creds =
    client?.getCredentials?.() ||
    client?.deps?.authClient?.getCurrentCredentials?.() ||
    client?.deps?.getCurrentCredentials?.()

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
      const sds = client?.deps?.signalDeviceSync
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
      const sds = client?.deps?.signalDeviceSync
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

let warnedNoDispatch = false

export function installSelectiveGroupRelay(client) {
  const md = client?.deps?.messageDispatch
  if (!md) {
    if (!warnedNoDispatch) {
      warnedNoDispatch = true
      console.warn(
        '[RELAY] client.deps.messageDispatch tidak tersedia pada zapo-js ini. ' +
        'Selective group relay tidak dipasang; cek kompatibilitas versi.'
      )
    }
    return
  }
  if (md._selectiveRelayInstalled) return

  const gmc = md.deps?.groupMetadataCache
  const retryTracker = md.deps?.retryTracker
  if (
    !gmc ||
    typeof gmc.resolveParticipantUsers !== 'function' ||
    typeof gmc.refreshParticipantUsers !== 'function' ||
    typeof md.publishGroupSenderKeyMessage !== 'function'
  ) {
    console.warn(
      '[RELAY] Struktur internal messageDispatch berubah. ' +
      'Selective group relay dilewati agar tidak merusak kirim grup.'
    )
    return
  }

  md._selectiveRelayInstalled = true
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
        const meta = getCachedGroupMetadata(groupJid) || (await getGroupMetadata(groupJid, client).catch(() => null))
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
        client,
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
            client,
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

export async function prepareSelectiveOptions(client, groupJid, targets, options = {}) {
  if (!isGroupJid(groupJid)) {
    return { ...options }
  }

  installSelectiveGroupRelay(client)
  const targetList = Array.isArray(targets) ? targets : [targets]
  const selectiveTargets = await resolveTargetUserJids(
    client,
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

export async function sendSelectiveGroupMessage(client, groupJid, content, targets, options = {}) {
  if (!isGroupJid(groupJid)) {
    return client.message.send(groupJid, content, options)
  }

  try {
    const opts = await prepareSelectiveOptions(client, groupJid, targets, options)
    return await client.message.send(groupJid, content, opts)
  } catch (err) {
    console.error('[SEND PRIVATE RELAY] Gagal kirim pesan selektif, fallback ke kirim normal:', err?.message || err)
    return client.message.send(groupJid, content, options)
  }
}

// ─────────────────────────────────────────────────────────────
// NIXCODE sPR (Pure Zapo-JS Native Selective Delivery)
// ─────────────────────────────────────────────────────────────

/**
 * sPR — Advanced WhatsApp Selective Message Delivery Function
 *
 * Supported options:
 * - target: Array of JIDs to filter (e.g. ['628xxx@s.whatsapp.net', '12345@lid'])
 * - mode: 'include' (only targets receive key) | 'exclude' (targets excluded)
 * - targetMe: boolean (whether own device receives message)
 * - hideDecryptFail: boolean (suppresses decryption error prompt on non-targets)
 * - additionalAttributes: object of extra stanza attributes
 * - additionalNodes / customNodes: array of extra XML nodes
 */
export async function sPR(
  client,
  jid,
  message,
  {
    messageId: msgId,
    additionalAttributes,
    additionalNodes,
    customNodes,
    targetMe = true,
    mode = 'include',
    target = [],
    hideDecryptFail = true,
    quote,
    mentions,
    ...extraOptions
  } = {}
) {
  if (!client?.message?.send) {
    throw new Error('sPR membutuhkan instance WaClient zapo-js yang valid.')
  }

  installSelectiveGroupRelay(client)

  const isGroup = isGroupJid(jid)
  let selectedTargets = []

  if (isGroup) {
    let groupData = null
    try {
      groupData = await getGroupMetadata(jid, client)
    } catch {}

    let allParticipants = groupData?.participants?.map((p) => p.id || p.jid || p.lid).filter(Boolean) || []
    const gmc = client?.deps?.messageDispatch?.deps?.groupMetadataCache || client?.deps?.groupMetadataCache
    if (allParticipants.length === 0 && gmc?.resolveParticipantUsers) {
      try {
        allParticipants = await gmc.resolveParticipantUsers(jid)
      } catch {}
    }
    const targetRules = await resolveTargetUserJids(client, jid, target, false)
    const targetRuleSet = new Set(targetRules)

    if (mode === 'include') {
      selectedTargets = targetRules
    } else {
      // Exclude mode: everyone except target
      selectedTargets = allParticipants.filter((p) => !targetRuleSet.has(toUserJid(p)))
    }

    const creds =
      client.getCredentials?.() ||
      client.deps?.authClient?.getCurrentCredentials?.() ||
      client.deps?.getCurrentCredentials?.()

    if (targetMe !== false) {
      if (creds?.meJid) selectedTargets.push(toUserJid(creds.meJid))
      if (creds?.meLid) selectedTargets.push(toUserJid(creds.meLid))
    } else if (mode === 'exclude') {
      const selfSet = new Set([creds?.meJid, creds?.meLid].filter(Boolean).map((v) => toUserJid(v)))
      if (selfSet.size > 0) {
        selectedTargets = selectedTargets.filter((p) => !selfSet.has(toUserJid(p)))
      }
    }

    if (mode === 'exclude' && selectedTargets.length === 0) {
      return null
    }
  } else {
    selectedTargets = Array.isArray(target) ? target : [target]
  }

  const finalNodes = customNodes || additionalNodes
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
    ...(finalNodes ? { customNodes: finalNodes } : {})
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

  return client.message.send(jid, contentToSend, opts)
}

export const sendPrivateRelay = sPR
export default sPR

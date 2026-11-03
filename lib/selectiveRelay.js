// lib/selectiveRelay.js
// Selective Message Distribution Engine (SPRNIXEL adapted for Zapo-js)
// Allows sending group messages decryptable ONLY by specific target members,
// suppressing "Waiting for this message" on non-target devices via decrypt-fail="hide".

import {
  toUserJid,
  isGroupJid,
  parseSignalAddressFromJid,
  isLidJid
} from 'zapo-js'

/**
 * Resolves comprehensive target user JIDs (PN, LID, and self) for selective distribution.
 * @param {object} sock - WaClient instance
 * @param {string} groupJid - WhatsApp group JID
 * @param {string[]} targets - Target JIDs or phone numbers
 * @param {boolean} [includeSelf=true] - Whether to include bot's own devices
 * @returns {Promise<string[]>} Array of unique participant user JIDs
 */
export async function resolveTargetUserJids(sock, groupJid, targets, includeSelf = true) {
  const result = new Set()
  const targetList = Array.isArray(targets) ? targets : [targets]

  // 1. Ambil metadata grup yang ter-cache untuk mapping PN <-> LID
  let groupMeta = null
  try {
    const { getGroupMetadata } = await import('../db/groupCache.js')
    groupMeta = await getGroupMetadata(groupJid, sock)
  } catch {}

  const participants = groupMeta?.participants || []

  for (const rawTarget of targetList) {
    if (!rawTarget) continue
    const target = String(rawTarget).trim()
    const cleanUser = target.split('@')[0].split(':')[0]

    result.add(toUserJid(target))

    // Cocokkan dengan anggota grup yang terdaftar di metadata
    for (const p of participants) {
      const pId = p.id || p.jid || ''
      const pLid = p.lid || ''
      const pPn = p.pn || p.phoneNumber || ''

      const match =
        (pId && pId.startsWith(cleanUser)) ||
        (pLid && pLid.startsWith(cleanUser)) ||
        (pPn && pPn.startsWith(cleanUser))

      if (match) {
        if (pId) result.add(toUserJid(pId))
        if (pLid) result.add(toUserJid(pLid))
        if (pPn) {
          const pnJid = pPn.includes('@') ? pPn : `${pPn}@s.whatsapp.net`
          result.add(toUserJid(pnJid))
        }
      }
    }

    // Resolusi silang via signalDeviceSync jika tersedia
    try {
      const pair = await sock.deps?.signalDeviceSync?.resolveUserJidPair(target)
      if (pair?.pnJid) result.add(toUserJid(pair.pnJid))
      if (pair?.lidJid) result.add(toUserJid(pair.lidJid))
    } catch {}
  }

  // 2. Sertakan perangkat bot sendiri agar bot bisa melihat pesan yang dikirimnya
  if (includeSelf) {
    try {
      const creds = sock.deps?.authClient?.getCurrentCredentials?.()
      if (creds?.meJid) result.add(toUserJid(creds.meJid))
      if (creds?.meLid) result.add(toUserJid(creds.meLid))
    } catch {}
  }

  return Array.from(result)
}

/**
 * Memasang selective distribution hook pada dispatch coordinator WaClient.
 * Hook ini mendeteksi opsi `selectiveTargets` pada pemanggilan `sock.message.send`.
 * @param {object} sock - WaClient instance
 */
export function installSelectiveGroupRelay(sock) {
  const md = sock.deps?.messageDispatch
  if (!md || md._selectiveRelayInstalled) return
  md._selectiveRelayInstalled = true

  const originalPublish = md.publishGroupSenderKeyMessage.bind(md)

  md.publishGroupSenderKeyMessage = async function (groupJid, envelope, retryContext = {}) {
    const selectiveTargets = envelope.sendOptions?.selectiveTargets

    // Jika tidak meminta selective distribution, jalankan alur standar grup
    if (!selectiveTargets || !Array.isArray(selectiveTargets) || selectiveTargets.length === 0) {
      return originalPublish(groupJid, envelope, retryContext)
    }

    const meJid = this.requireCurrentMeJid('sendMessage')
    const addressingMode =
      retryContext.forceAddressingMode ??
      this.resolveGroupAddressingMode(selectiveTargets, groupJid)
    const senderJid = this.resolveSenderForAddressingMode(addressingMode, meJid)
    const sender = parseSignalAddressFromJid(senderJid)

    // 1. Hapus sender key lama agar Zapo-js wajib generate keyId baru (one-off ephemeral key)
    try {
      await this.deps.senderKeyManager?.store?.deleteDeviceSenderKey(sender, groupJid)
    } catch {}

    // 2. Pasang suppress decrypt-fail="hide" pada level envelope & stanza
    const originalDecryptFail = envelope.decryptFail
    envelope.decryptFail = 'hide'
    envelope.sendOptions.additionalAttributes = {
      ...(envelope.sendOptions.additionalAttributes || {}),
      'decrypt-fail': 'hide'
    }

    // 3. Batasi resolusi peserta grup HANYA ke target yang dipilih
    const gmc = this.deps.groupMetadataCache
    const originalResolveParticipants = gmc.resolveParticipantUsers.bind(gmc)
    const originalRefreshParticipants = gmc.refreshParticipantUsers.bind(gmc)

    gmc.resolveParticipantUsers = async () => selectiveTargets
    gmc.refreshParticipantUsers = async () => selectiveTargets

    let result
    try {
      result = await originalPublish(groupJid, envelope, {
        ...retryContext,
        forceAddressingMode: addressingMode
      })
    } finally {
      // 4. Pulihkan kembali resolver peserta grup asli
      gmc.resolveParticipantUsers = originalResolveParticipants
      gmc.refreshParticipantUsers = originalRefreshParticipants
      envelope.decryptFail = originalDecryptFail

      // 5. Bersihkan kembali ephemeral key agar pesan normal berikutnya tidak terganggu
      try {
        await this.deps.senderKeyManager?.store?.deleteDeviceSenderKey(sender, groupJid)
      } catch {}
    }

    return result
  }
}

/**
 * Mengirim pesan ke grup dengan distribusi selektif (hanya target yang bisa membaca).
 * Anggota grup lain yang tidak tercantum dalam `targets` tidak akan menerima kunci dekripsi,
 * dan aplikasi WhatsApp mereka akan otomatis menyembunyikan pesan tanpa error.
 *
 * @param {object} sock - WaClient instance
 * @param {string} groupJid - JID grup tujuan
 * @param {object} content - Konten pesan (teks, gambar, dokumen, dll)
 * @param {string[]|string} targets - JID penerima target
 * @param {object} [options={}] - Opsi pesan standar (mentions, quote, targetMe, dll)
 * @returns {Promise<any>}
 */
export async function sendSelectiveGroupMessage(sock, groupJid, content, targets, options = {}) {
  // Jika bukan grup (misal DM / private chat), kirim standar tanpa selective fanout
  if (!isGroupJid(groupJid)) {
    return sock.message.send(groupJid, content, options)
  }

  try {
    // Pastikan hook terpasang
    installSelectiveGroupRelay(sock)

    const targetList = Array.isArray(targets) ? targets : [targets]
    const selectiveTargets = await resolveTargetUserJids(
      sock,
      groupJid,
      targetList,
      options.targetMe !== false
    )

    return await sock.message.send(groupJid, content, {
      ...options,
      selectiveTargets,
      hideDecryptFail: true
    })
  } catch (err) {
    console.error('[SELECTIVE RELAY] Gagal kirim pesan selektif, fallback ke kirim normal:', err?.message || err)
    // Fallback darurat ke pengiriman normal agar verifikasi/pesan tidak macet
    return sock.message.send(groupJid, content, options)
  }
}

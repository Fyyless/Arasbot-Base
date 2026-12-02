// lib/voip.js
// Group call (VoIP) state, listener, dan helper untuk Arasbot.
// Butuh @zapo-js/voip >= 1.4.0. Plugin dipasang di src/createClient.js.

import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { isLidJid } from 'zapo-js'
import { config } from '../settings.js'
import { getGroupMetadata, getCachedGroupMetadata } from '../db/groupCache.js'

const VOIP = config.voip || {}

const SAMPLE_RATE = 16000
export const MAX_CONCURRENT_CALLS = 1
export const MAX_GROUP_PARTICIPANTS = 0 // 0 = ring semua participant grup
const RECORD_DIR = 'store/audio/calls'
const AUTO_REJECT_UNKNOWN = true
const HANGUP_AFTER_AUDIO = false
const RECORD_LIMIT_SEC = Math.min(Math.max(Number(VOIP.maxDurationSec) || 300, 1), 600)
const MAX_RECORD_SAMPLES = SAMPLE_RATE * RECORD_LIMIT_SEC

// @zapo-js/voip men-decode audio lewat `ffmpeg` dari PATH. Arasbot pakai
// @ffmpeg-installer/ffmpeg, jadi folder binary-nya ditempel ke PATH di awal.
;(function ensureFfmpegOnPath() {
  try {
    const bin = process.env.FFMPEG_PATH || ffmpegInstaller?.path
    if (!bin) return
    const dir = path.dirname(bin)
    const parts = String(process.env.PATH || '').split(path.delimiter)
    if (!parts.includes(dir)) {
      process.env.PATH = `${dir}${path.delimiter}${process.env.PATH || ''}`
    }
  } catch {}
})()

const calls = new Map() // callId -> session
const finalized = new Set()
let listenersInstalled = false
let lastJoinable = null

function ownerJid() {
  const digits = String(config.owner || '').replace(/\D/g, '')
  return digits ? `${digits}@s.whatsapp.net` : null
}

async function notifyOwner(client, text) {
  const jid = ownerJid()
  if (!jid) return
  try {
    await client.message.send(jid, { conversation: text })
  } catch {}
}

function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function groupName(groupJid) {
  if (!groupJid) return null
  return getCachedGroupMetadata(groupJid)?.subject || null
}

function callChat(call) {
  return call?.groupJid || call?.peerJid || null
}

function accountId(jid) {
  return String(jid || '').split('@')[0].split(':')[0]
}

function pickLid(participant) {
  for (const candidate of [participant?.lid, participant?.lidJid, participant?.jid]) {
    if (typeof candidate === 'string' && isLidJid(candidate)) return candidate
  }
  return null
}

function isSelfParticipant(participant, creds) {
  const meLid = accountId(creds?.meLid)
  const mePn = accountId(creds?.meJid)
  const ids = [participant?.lid, participant?.jid, participant?.phoneNumber]
    .filter(Boolean)
    .map(accountId)
  return (meLid && ids.includes(meLid)) || (mePn && ids.includes(mePn))
}

export function isVoipEnabled() {
  return Boolean(VOIP.enabled)
}

export function resolveGroupParticipants(client, groupJid, limit = MAX_GROUP_PARTICIPANTS) {
  return getGroupMetadata(groupJid, client).then((meta) => {
    if (!meta?.participants?.length) {
      throw new Error('Metadata grup kosong atau tidak bisa diambil.')
    }

    const creds = client.getCredentials?.() || {}
    const max = Number(limit) > 0 ? Math.floor(Number(limit)) : Infinity
    const seen = new Set()
    const participants = []
    let skipped = 0
    let self = 0

    for (const p of meta.participants) {
      if (isSelfParticipant(p, creds)) {
        self++
        continue
      }
      const lid = pickLid(p)
      if (!lid) {
        skipped++
        continue
      }
      if (seen.has(lid)) continue
      seen.add(lid)
      participants.push({ jid: lid })
      if (participants.length >= max) break
    }

    return {
      participants,
      total: meta.participants.length,
      skipped,
      self,
      groupName: meta.subject || null
    }
  })
}

function ensureSession(call, extra = {}) {
  if (!call?.callId) return null
  let session = calls.get(call.callId)
  if (session) {
    Object.assign(session, extra)
    return session
  }
  finalized.delete(call.callId)
  session = {
    callId: call.callId,
    groupJid: call.groupJid || extra.groupJid || null,
    chat: extra.chat || callChat(call),
    groupName: extra.groupName || groupName(call.groupJid),
    startedAt: Date.now(),
    connectedAt: null,
    announcedActive: false,
    recording: Boolean(VOIP.recordInbound),
    chunks: [],
    samples: 0,
    autoLeaveTimer: null,
    audioTemp: extra.audioTemp || null,
    audioPlayed: false,
    muted: false
  }
  calls.set(call.callId, session)
  return session
}

function clearAutoLeave(session) {
  if (session?.autoLeaveTimer) {
    clearTimeout(session.autoLeaveTimer)
    session.autoLeaveTimer = null
  }
}

function armAutoLeave(client, session) {
  clearAutoLeave(session)
  const limit = Number(VOIP.maxDurationSec) || 0
  if (!limit || limit <= 0) return
  session.autoLeaveTimer = setTimeout(() => {
    void leaveCall(client, session.callId).catch(() => {})
  }, limit * 1000)
  session.autoLeaveTimer.unref?.()
}

function encodeWav(chunks, totalSamples) {
  const pcm = Buffer.allocUnsafe(totalSamples * 2)
  let offset = 0
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length && offset < pcm.length; i += 1) {
      const v = Math.max(-1, Math.min(1, chunk[i]))
      pcm.writeInt16LE(Math.round(v * 32767), offset)
      offset += 2
    }
  }

  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(SAMPLE_RATE, 24)
  header.writeUInt32LE(SAMPLE_RATE * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)

  return Buffer.concat([header, pcm])
}

async function saveRecording(client, call, session) {
  if (!session.recording || !session.samples || !session.chunks.length) return null

  const dir = path.resolve(RECORD_DIR)
  await fsp.mkdir(dir, { recursive: true })

  const wav = encodeWav(session.chunks, session.samples)
  const file = path.join(dir, `call-${String(call.callId).replace(/[^\w-]/g, '_')}.wav`)
  await fsp.writeFile(file, wav)

  const jid = ownerJid()
  if (jid) {
    try {
      await client.message.send(jid, {
        type: 'document',
        media: wav,
        mimetype: 'audio/wav',
        fileName: path.basename(file)
      })
    } catch {}
  }

  return { file, bytes: wav.length }
}

async function cleanupAudioTemp(session) {
  if (!session?.audioTemp) return
  await fsp.unlink(session.audioTemp).catch(() => {})
  session.audioTemp = null
}

async function finalizeCall(client, call) {
  if (!call?.isGroupCall) {
    calls.delete(call?.callId)
    return
  }
  if (finalized.has(call.callId)) return
  finalized.add(call.callId)
  if (finalized.size > 50) finalized.delete(finalized.values().next().value)

  const session = calls.get(call.callId) || ensureSession(call)
  clearAutoLeave(session)

  const durationSec = session.connectedAt
    ? Math.floor((Date.now() - session.connectedAt) / 1000)
    : Math.floor((Date.now() - session.startedAt) / 1000)

  let recording = null
  try {
    recording = await saveRecording(client, call, session)
  } catch {}

  await cleanupAudioTemp(session)
  calls.delete(call.callId)

  if (call.isGroupCall && call.stateData?.endReason !== 'group_call_ended') {
    lastJoinable = {
      callId: call.callId,
      groupJid: call.groupJid || session.groupJid,
      at: Date.now(),
      reason: call.stateData?.endReason || null
    }
  } else if (call.stateData?.endReason === 'group_call_ended') {
    lastJoinable = null
  }

  const name = session.groupName || groupName(session.groupJid) || session.groupJid || '-'
  const lines = [
    '📞 Group call selesai',
    `Grup: ${name}`,
    `Durasi: ${formatDuration(durationSec)}`
  ]
  if (recording) lines.push(`Rekaman: ${path.basename(recording.file)}`)
  if (call.stateData?.endReason) lines.push(`Alasan: ${call.stateData.endReason}`)
  await notifyOwner(client, lines.join('\n'))
}

async function handleIncoming(client, call, session) {
  if (!call.isGroupCall) return

  const allowed = isGroupAllowed(call.groupJid)

  if (AUTO_REJECT_UNKNOWN && !allowed) {
    await client.voip.rejectCall(call.callId).catch(() => {})
    return
  }

  if (VOIP.autoAnswer && allowed) {
    await client.voip.acceptCall(call.callId).catch(() => {})
    return
  }

  const name = session.groupName || groupName(call.groupJid) || call.groupJid || '-'
  await notifyOwner(client,
    '📞 Group call masuk\n' +
    `Grup: ${name}\n` +
    `Creator: ${call.callCreator || '-'}\n\n` +
    'Jawab: .call answer\n' +
    'Tolak: .call reject'
  )
}

export function isGroupAllowed(groupJid) {
  const list = Array.isArray(VOIP.allowlistGroups) ? VOIP.allowlistGroups.filter(Boolean) : []
  if (!list.length) return true
  return list.includes(groupJid)
}

// @zapo-js/voip 1.4.0 menerima `audioFile` di startCall tetapi belum
// memutarnya (hanya ada di komentar). Jadi audio baru dimuat saat call
// benar-benar aktif (ada participant lain yang join).
async function flushPendingAudio(client, call, session) {
  if (!session?.audioTemp || session.audioPlayed) return
  const file = session.audioTemp
  session.audioPlayed = true
  try {
    await client.voip.loadAudio(call.callId, file)
    console.log(`[VOIP] audio diputar untuk call ${call.callId}`)
  } catch (err) {
    session.audioPlayed = false
    console.error(`[VOIP] gagal memutar audio: ${err?.message || err}`)
    void notifyOwner(client, `❌ Gagal putar audio: ${err?.message || err}`)
  }
}

export function installVoipListeners(client) {
  if (!VOIP.enabled || listenersInstalled || typeof client?.on !== 'function') return
  listenersInstalled = true

  client.on('voip_call_incoming', (call) => {
    try {
      const session = ensureSession(call)
      console.log(`[VOIP] incoming call ${call.callId} group=${call.groupJid || '-'}`)
      void handleIncoming(client, call, session).catch(() => {})
    } catch {}
  })

  client.on('voip_call_state', (call) => {
    try {
      const session = ensureSession(call)
      const state = call.stateData?.state || '-'
      const roster = call.groupComposition?.participants?.length || 0
      console.log(`[VOIP] state=${state} call=${call.callId} group=${call.groupJid || '-'} roster=${roster}`)
      if (call.isActive && !session.connectedAt) {
        session.connectedAt = Date.now()
        armAutoLeave(client, session)
        void flushPendingAudio(client, call, session)
      }
      if (call.isActive && !session.announcedActive) {
        session.announcedActive = true
        const name = session.groupName || groupName(session.groupJid) || session.groupJid || '-'
        void notifyOwner(client,
          '📞 Group call aktif\n' +
          `Grup: ${name}\n` +
          'Keluar: .call leave\n' +
          'Status: .call status'
        )
      }
    } catch (err) {
      console.error(`[VOIP] state listener error: ${err?.message || err}`)
    }
  })

  client.on('voip_call_ended', (call) => {
    console.log(`[VOIP] ended call=${call.callId} reason=${call.stateData?.endReason || '-'}`)
    void finalizeCall(client, call).catch(() => {})
  })

  client.on('voip_call_inbound_audio', ({ call, pcm }) => {
    try {
      const session = calls.get(call?.callId)
      if (!session?.recording || !pcm?.length) return
      if (session.samples >= MAX_RECORD_SAMPLES) return
      const room = MAX_RECORD_SAMPLES - session.samples
      const copy = pcm.length > room ? new Float32Array(pcm.subarray(0, room)) : new Float32Array(pcm)
      session.chunks.push(copy)
      session.samples += copy.length
    } catch {}
  })

  client.on('voip_call_error', (err) => {
    void notifyOwner(client, `❌ VoIP error: ${err?.message || err}`)
  })

  client.on('voip_call_outbound_audio_finished', (call) => {
    if (!HANGUP_AFTER_AUDIO) return
    void client.voip.leaveCall(call.callId).catch(() => {})
  })
}

export async function startGroupCall(client, groupJid, options = {}) {
  if (!VOIP.enabled) throw new Error('VoIP nonaktif di settings.')

  const resolved = await resolveGroupParticipants(client, groupJid, options.limit)
  if (!resolved.participants.length) {
    throw new Error('Tidak ada participant dengan LID yang bisa di-ring.')
  }

  console.log(`[VOIP] start group call ${groupJid} ring=${resolved.participants.length}/${resolved.total}`)

  const callId = await client.voip.startCall({
    groupJid,
    participants: resolved.participants
  })

  ensureSession(
    { callId, groupJid, peerJid: groupJid },
    {
      chat: groupJid,
      groupJid,
      groupName: resolved.groupName,
      audioTemp: options.audioTemp || options.audioFile || null
    }
  )

  return { callId, ...resolved }
}

function findCall(client, predicate) {
  const list = client?.voip?.getCalls?.() || []
  return list.find(predicate) || null
}

export function findRingingIncoming(client) {
  return findCall(client, (c) =>
    c.isGroupCall && c.stateData?.state === 'incoming_ringing' && c.canAccept !== false
  )
}

export function findActiveCall(client) {
  return findCall(client, (c) => c.stateData?.state === 'active')
}

export function findGroupCall(client) {
  return findCall(client, (c) =>
    c.isGroupCall && ['ringing', 'incoming_ringing', 'connecting', 'active', 'on_hold'].includes(c.stateData?.state)
  )
}

export async function answerCall(client) {
  const call = findRingingIncoming(client)
  if (!call) throw new Error('Tidak ada group call yang ringing.')
  await client.voip.acceptCall(call.callId)
  return call
}

export async function rejectCall(client) {
  const call = findRingingIncoming(client)
  if (!call) throw new Error('Tidak ada group call yang ringing.')
  await client.voip.rejectCall(call.callId)
  return call
}

export async function leaveCall(client, callId) {
  const call = callId
    ? client.voip.getCall?.(callId)
    : (findActiveCall(client) || findGroupCall(client))
  if (!call) throw new Error('Tidak ada group call aktif.')
  if (call.stateData?.state === 'incoming_ringing') {
    await client.voip.rejectCall(call.callId)
    return call
  }
  await client.voip.endCall(call.callId)
  return call
}

export async function joinCall(client) {
  if (!lastJoinable) throw new Error('Tidak ada group call yang bisa di-join.')
  await client.voip.joinCall(lastJoinable.callId)
  return lastJoinable
}

export function setMute(client, muted) {
  const call = findActiveCall(client)
  if (!call) throw new Error('Tidak ada group call aktif.')
  client.voip.setMute(call.callId, muted)
  const session = calls.get(call.callId) || ensureSession(call)
  session.muted = muted
  return call
}

export function setRecording(client, on) {
  const call = findActiveCall(client) || findGroupCall(client)
  if (!call) throw new Error('Tidak ada group call aktif.')
  const session = calls.get(call.callId) || ensureSession(call)
  session.recording = Boolean(on)
  if (on && !session.chunks.length) {
    session.chunks = []
    session.samples = 0
  }
  return session
}

export async function playAudio(client, filePath, temp = false) {
  const call = findActiveCall(client)
  if (!call) throw new Error('Tidak ada group call aktif.')
  await client.voip.loadAudio(call.callId, filePath)
  const session = calls.get(call.callId) || ensureSession(call)
  session.audioPlayed = true
  if (temp) {
    if (session.audioTemp && session.audioTemp !== filePath) {
      await fsp.unlink(session.audioTemp).catch(() => {})
    }
    session.audioTemp = filePath
  }
  return call
}

export async function writeTempAudio(buffer, mimetype = 'audio/ogg') {
  const ext = mimetype.includes('ogg') ? 'ogg'
    : mimetype.includes('mpeg') || mimetype.includes('mp3') ? 'mp3'
    : mimetype.includes('mp4') || mimetype.includes('m4a') ? 'm4a'
    : mimetype.includes('wav') ? 'wav'
    : mimetype.includes('webm') ? 'webm'
    : 'bin'
  const file = path.join(os.tmpdir(), `arasbot-call-${Date.now()}-${Math.random().toString(16).slice(2)}.${ext}`)
  await fsp.writeFile(file, buffer)
  return file
}

export function buildStatusText(client) {
  const list = client?.voip?.getCalls?.() || []
  if (!list.length) return 'Tidak ada group call aktif.'

  const blocks = []
  for (const call of list) {
    if (!call.isGroupCall) continue
    const session = calls.get(call.callId)
    const name = session?.groupName || groupName(call.groupJid) || call.groupJid || '-'
    const durationSec = session?.connectedAt
      ? Math.floor((Date.now() - session.connectedAt) / 1000)
      : call.stateData?.durationSecs || 0

    const roster = call.groupComposition?.participants || []
    const connected = roster.filter((p) => p.state === 'connected')
    const names = connected.map((p) => accountId(p.jid)).slice(0, 10)

    blocks.push([
      `📞 Group call ${call.stateData?.state || '-'}`,
      `Grup: ${name}`,
      `Durasi: ${formatDuration(durationSec)}`,
      `Di call: ${connected.length}${names.length ? ` (${names.join(', ')})` : ''}`,
      `Rekaman: ${session?.recording ? 'ON' : 'OFF'}`,
      `Mute: ${session?.muted ? 'ON' : 'OFF'}`
    ].join('\n'))
  }

  return blocks.length ? blocks.join('\n\n') : 'Tidak ada group call aktif.'
}

export function clearListenersFlagForTest() {
  listenersInstalled = false
  calls.clear()
  finalized.clear()
  lastJoinable = null
}

// Dipakai test/manual: pastikan tidak ada sesi menggantung.
export function getSessions() {
  return calls
}
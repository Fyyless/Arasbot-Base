// plugins/owner/call.js
// Group call (VoIP) — owner only.

import fsp from 'node:fs/promises'
import {
  isVoipEnabled,
  startGroupCall,
  answerCall,
  rejectCall,
  leaveCall,
  joinCall,
  findActiveCall,
  setMute,
  setRecording,
  playAudio,
  writeTempAudio,
  buildStatusText,
  MAX_GROUP_PARTICIPANTS
} from '../../lib/voip.js'
import { prepareYouTubeAudio } from '../../lib/callMusic.js'

const HELP =
  '📞 *GROUP CALL + MUSIK*\n\n' +
  '• `.call <nama lagu>` — mulai call + putar lagu dari YouTube\n' +
  '• `.call` — mulai group call di grup ini (diam)\n' +
  '• `.call <groupJid>` — mulai ke grup lain\n' +
  '• `.call <groupJid> <nama lagu>` — mulai ke grup lain + putar lagu\n' +
  '• `.call <nama lagu> --top 5` — batasi jumlah yang di-ring\n' +
  '• `.call answer` — jawab group call masuk\n' +
  '• `.call reject` — tolak group call\n' +
  '• `.call leave` — keluar dari group call\n' +
  '• `.call join` — masuk lagi ke call yang tadi di-skip\n' +
  '• `.call status` — lihat status & participant\n' +
  '• `.call mute | unmute` — mute/unmute mic bot\n' +
  '• `.call rec on | off` — rekam audio grup\n' +
  '• `.call play <nama lagu>` — putar lagu ke call aktif\n' +
  '• `.call play` — putar voice note/audio (reply dulu)\n\n' +
  'Reply voice note lalu `.call` untuk memutar audio setelah call aktif.\n' +
  'Command ini cuma bisa dipakai owner.'

const SUBCOMMANDS = new Set([
  'help', 'bantuan', 'menu',
  'answer', 'jawab', 'terima',
  'reject', 'tolak',
  'leave', 'end', 'keluar', 'tutup', 'hangup',
  'join', 'masuk',
  'status', 'cek',
  'mute', 'bisukan',
  'unmute', 'suara',
  'rec', 'rekam',
  'play', 'putar'
])

function getArgs(m) {
  if (Array.isArray(m.args)) return m.args
  const text = String(m.text || '')
  const command = String(m.command || 'call')
  const lower = text.toLowerCase()
  const index = lower.indexOf(command.toLowerCase())
  const rest = index >= 0 ? text.slice(index + command.length) : text
  return rest.trim().split(/\s+/).filter(Boolean)
}

function parseOnOff(value) {
  const v = String(value || '').toLowerCase()
  if (['on', '1', 'true', 'ya', 'aktif'].includes(v)) return true
  if (['off', '0', 'false', 'tidak', 'mati'].includes(v)) return false
  return null
}

function normalizeGroupJid(value) {
  const raw = String(value || '').trim()
  if (!raw) return null
  if (/@g\.us$/i.test(raw)) return raw.toLowerCase()
  if (/^\d{8,}$/.test(raw)) return `${raw}@g.us`
  return null
}

async function quotedAudioPath(m) {
  if (!m.quoted) return null
  const mediaType = String(m.quoted.mediaType || '')
  const mime = String(m.quoted.mime || '')
  if (!mediaType.startsWith('audio') && !mime.startsWith('audio')) return null
  const bytes = Buffer.from(await m.quoted.download())
  if (!bytes.length) return null
  return writeTempAudio(bytes, mime || 'audio/ogg')
}

function parseTop(args) {
  const index = args.findIndex((a) => String(a).toLowerCase() === '--top')
  if (index < 0) return null
  const n = Number(args[index + 1])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null
}

// Ambil query lagu dari args default: buang token groupJid dan pasangan `--top N`.
function extractSongQuery(args) {
  const out = []
  for (let i = 0; i < args.length; i += 1) {
    const a = String(args[i])
    if (a.toLowerCase() === '--top') {
      i += 1
      continue
    }
    if (normalizeGroupJid(a)) continue
    out.push(a)
  }
  return out.join(' ').trim()
}

export default {
  command: 'call',
  alias: ['callgroup', 'voip'],
  category: 'owner',
  description: 'Group call WhatsApp (VoIP): mulai, jawab, keluar, status, rekam.',
  onlyOwner: true,

  async execute(m, { client }) {
    const args = getArgs(m)
    const sub = String(args[0] || '').toLowerCase()

    // NO_PREFIX=true bikin kata "call" gampang kepicu di chat biasa. Kalau
    // command diketik tanpa prefix, cuma lanjut untuk subcommand/JID yang jelas.
    if (!m.prefix && sub) {
      const explicitTarget = normalizeGroupJid(args[0]) || String(args[0]).startsWith('--')
      if (!SUBCOMMANDS.has(sub) && !explicitTarget) return
    }

    if (!isVoipEnabled()) {
      return m.reply(
        '❌ VoIP nonaktif.\n\n' +
        'Set `voip.enabled = true` di `settings.js`, lalu restart bot.'
      )
    }

    if (!client.voip) {
      return m.reply(
        '❌ Plugin VoIP belum aktif.\n\n' +
        'Jalankan `npm install` lalu restart bot supaya `@zapo-js/voip` terpasang.'
      )
    }

    try {
      if (['help', 'bantuan', 'menu'].includes(sub)) {
        return m.reply(HELP)
      }

      if (['answer', 'jawab', 'terima'].includes(sub)) {
        const call = await answerCall(client)
        return m.reply(`✅ Group call dijawab.\nGrup: ${call.groupJid || '-'}`)
      }

      if (['reject', 'tolak'].includes(sub)) {
        const call = await rejectCall(client)
        return m.reply(`✅ Group call ditolak.\nGrup: ${call.groupJid || '-'}`)
      }

      if (['leave', 'end', 'keluar', 'tutup', 'hangup'].includes(sub)) {
        const call = await leaveCall(client)
        return m.reply(`👋 Keluar dari group call.\nGrup: ${call.groupJid || '-'}`)
      }

      if (['join', 'masuk'].includes(sub)) {
        const info = await joinCall(client)
        return m.reply(`↩️ Join ulang group call.\nGrup: ${info.groupJid || '-'}`)
      }

      if (['status', 'cek'].includes(sub)) {
        return m.reply(buildStatusText(client))
      }

      if (['mute', 'bisukan'].includes(sub)) {
        setMute(client, true)
        return m.reply('🔇 Mic bot di-mute.')
      }

      if (['unmute', 'suara'].includes(sub)) {
        setMute(client, false)
        return m.reply('🔊 Mic bot aktif lagi.')
      }

      if (['rec', 'rekam'].includes(sub)) {
        const on = parseOnOff(args[1])
        if (on === null) return m.reply('Format: `.call rec on` atau `.call rec off`')
        setRecording(client, on)
        return m.reply(on ? '🎙️ Rekaman group call: ON' : '⏹️ Rekaman group call: OFF')
      }

      if (['play', 'putar'].includes(sub)) {
        if (!findActiveCall(client)) return m.reply('❌ Tidak ada group call aktif.')

        const query = args.slice(1).join(' ').trim()
        if (query) {
          let track = null
          try {
            track = await prepareYouTubeAudio(query)
            await playAudio(client, track.file, true)
          } catch (err) {
            if (track?.file) await fsp.unlink(track.file).catch(() => {})
            throw err
          }
          return m.reply(
            `▶️ Diputar: ${track.title}` +
            (track.author ? ` — ${track.author}` : '')
          )
        }

        const file = await quotedAudioPath(m)
        if (!file) return m.reply('Reply voice note/audio dulu, atau tulis `.call play <nama lagu>`.')
        await playAudio(client, file, true)
        return m.reply('▶️ Audio diputar ke group call.')
      }

      // Default: mulai group call (putar lagu kalau ada query).
      const explicit = args.map(normalizeGroupJid).find(Boolean)
      const groupJid = explicit || (m.isGroup ? m.chat : null)
      if (!groupJid) {
        return m.reply(
          '❌ Mulai group call dari dalam grup, atau sebutkan groupJid:\n' +
          '`.call 120363431977320048@g.us`\n' +
          '`.call shape of you` — cari lagu di YouTube\n\n' +
          'Bantuan: `.call help`'
        )
      }

      const limit = parseTop(args) ?? MAX_GROUP_PARTICIPANTS
      const query = extractSongQuery(args)

      let track = null
      let audioFile = null
      if (query) {
        track = await prepareYouTubeAudio(query)
        audioFile = track.file
      } else {
        audioFile = await quotedAudioPath(m).catch(() => null)
      }

      let result
      try {
        result = await startGroupCall(client, groupJid, {
          limit,
          audioFile,
          audioTemp: audioFile
        })
      } catch (err) {
        if (audioFile) await fsp.unlink(audioFile).catch(() => {})
        throw err
      }

      const lines = [
        '📞 Group call dimulai',
        `Grup: ${result.groupName || groupJid}`,
        `Di-ring: ${result.participants.length}/${result.total}` +
          (result.skipped ? ` (${result.skipped} tanpa LID di-skip)` : '')
      ]
      if (track) {
        lines.push(`Lagu: ${track.title}${track.author ? ` — ${track.author}` : ''}`)
        lines.push('Audio otomatis diputar begitu ada yang join call.')
      } else if (audioFile) {
        lines.push('Audio: voice note diputar setelah call aktif')
      }
      lines.push('', 'Join call dulu biar dengar suara bot.', 'Keluar: `.call leave`', 'Status: `.call status`')

      return m.reply(lines.join('\n'))
    } catch (err) {
      return m.reply(`❌ Group call gagal: ${err?.message || err}`)
    }
  }
}
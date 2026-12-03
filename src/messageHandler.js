// src/messageHandler.js

import chalk from 'chalk'
import path from 'path'
import { fileURLToPath } from 'url'
import { serializeMessage, logPesanMasuk, extractIdentityPair } from '../handler.js'
import { loadPlugins, watchPlugins } from '../lib/loadPlugins.js'
import { checkCooldown } from '../lib/cooldown.js'
import { reportError } from '../lib/errorReporter.js'
import { saveOrUpdateContact } from '../db/contacts.js'
import { config } from '../settings.js'
import { isGroupFeatureEnabled } from '../db/group.js'
import { getGroupMetadata, getCachedGroupMetadata } from '../db/groupCache.js'
import { handleGroupMessage } from './groupHandler.js'
import { capture as captureViewOnce } from '../lib/viewOnceCache.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PLUGINS_DIR = path.join(__dirname, '..', 'plugins')

const handledCommandIds = new Set()
const MAX_HANDLED_COMMANDS = 1000

// Waktu terakhir bot terhubung ke WA. Dipakai buat membuang pesan yang
// dikirim sebelum bot nyala (offline queue), walaupun event.offline nggak ada.
// null = belum pernah connected / sedang putus -> semua pesan dibuang dulu.
let onlineSince = null

// True selama WA masih mem-flush antrean offline (event `offline_resume`
// berstatus `resuming`). Ini sinyal paling andal: `event.offline` sering nggak
// diset, dan timestamp kadang lolos dari filter. Selama true, semua pesan
// dibuang tanpa melihat timestamp.
let offlineResumeActive = false
let offlineResumeTotal = 0

export function markBotOnline(client) {
  const skew = Number(client?.getClockSkewMs?.()) || 0
  onlineSince = Math.floor((Date.now() + skew) / 1000)
  console.log(`[MESSAGE] bot online sejak (server time): ${onlineSince}`)
}
export function markBotOffline() {
  onlineSince = null
  offlineResumeActive = false
  console.log('[MESSAGE] bot offline, pesan masuk diabaikan sampai connected')
}
export function markOfflineResume(event) {
  if (!event) return
  if (event.status === 'resuming') {
    if (!offlineResumeActive) {
      offlineResumeActive = true
      offlineResumeTotal = Number(event.totalStanzas) || 0
      console.log(`[MESSAGE] offline resume mulai (${offlineResumeTotal} stanza) - pesan ditahan`)
    }
    return
  }
  if (event.status === 'complete' && offlineResumeActive) {
    offlineResumeActive = false
    const left = Number(event.remainingStanzas) || 0
    console.log(
      `[MESSAGE] offline resume selesai (sisa ${left}, forced=${Boolean(event.forced)})`
    )
  }
}

function claimCommand(id) {
  if (!id || handledCommandIds.has(id)) return false
  handledCommandIds.add(id)
  if (handledCommandIds.size > MAX_HANDLED_COMMANDS) {
    handledCommandIds.delete(handledCommandIds.values().next().value)
  }
  return true
}

function extractArgs(m) {
  if (!m.command) return []
  const stripped = m.text.slice(m.prefix.length + m.command.length).trim()
  return stripped ? stripped.split(/\s+/) : []
}

async function processCommand(m, client) {
  if (!m.command) return

  const plugin = global.plugins?.get(m.command)
  if (!plugin) return

  // Mode Self
  if (config.self && !m.isOwner) return

  const args = extractArgs(m)
  m.args = args

  // Validasi Cooldown / Anti-Spam
  const { onCooldown, remainingMs } = checkCooldown(m.sender, plugin, m.isOwner)
  if (onCooldown) {
    const seconds = (remainingMs / 1000).toFixed(1)
    const cooldownTemplate = config.pesan.cooldown || 'Tolong jangan spam ya! Tunggu %s detik lagi... ⏳'
    const cooldownMsg = cooldownTemplate.replace('%s', seconds)

    if (plugin.category === 'rpg') {
      try {
        const { Button } = await import('../lib/messageBuilder.js')
        const allowNoPrefix = config.noprefix === true || String(config.noprefix).toLowerCase() === 'true'
        const activePrefix = m.prefix || (allowNoPrefix ? '' : (config.prefixes?.[0] || '.'))
        const fullCmd = `${activePrefix}${m.command}${args.length ? ' ' + args.join(' ') : ''}`
        const btn = new Button(client)
          .setTitle('⏳ Tunggu Sebentar')
          .setBody(`${cooldownMsg}\n\n⌨️ *Perintah Manual:* \`${fullCmd}\``)
          .setFooter(`Ketik: ${fullCmd}`)
          .addReply('🔄 Coba Lagi', fullCmd, { icon: 'REVIEW' })
        return btn.send(m.chat, { quoted: m.raw })
      } catch {}
    }

    return m.reply(cooldownMsg)
  }

  // Validasi Hak Akses
  if ((plugin.onlyOwner || plugin.ownerOnly) && !m.isOwner) return m.reply(config.pesan.ownerOnly)
  if ((plugin.onlyGroup || plugin.groupOnly) && !m.isGroup) return m.reply(config.pesan.groupOnly)
  if ((plugin.onlyPrivate || plugin.privateOnly) && m.isGroup) return m.reply(config.pesan.privateOnly)

  if (m.isGroup) {
    if (!getCachedGroupMetadata(m.chat)) {
      await getGroupMetadata(m.chat, client).catch(() => null)
    }

    // Fitur OnlyAdmin grup: hanya admin grup & owner yang bisa eksekusi command bot
    if (isGroupFeatureEnabled(m.chat, 'onlyadmin') && !m.isAdmin && !m.isOwner) {
      return
    }

    if ((plugin.onlyAdmin || plugin.adminOnly) && !m.isAdmin && !m.isOwner) {
      return m.reply(config.pesan.adminOnly)
    }

    if ((plugin.onlyBotAdmin || plugin.botAdminOnly) && !m.isBotAdmin) {
      return m.reply(config.pesan.botAdmin)
    }
  }

  console.log(chalk.magenta(`[CMD] -> ${m.prefix}${m.command} ${args.join(' ')}`.trim()))

  if (plugin.wait) {
    await m.reply(config.pesan.wait)
  }

  const context = { client, args, plugins: global.plugins }

  let typingInterval = null
  if (plugin.typing) {
    await client.presence.sendChatstate(m.chat, { state: 'composing' }).catch(() => {})
    typingInterval = setInterval(() => {
      client.presence.sendChatstate(m.chat, { state: 'composing' }).catch(() => {})
    }, 8000)
  }

  try {
    await plugin.execute(m, context)
  } catch (err) {
    await reportError(client, m, err, m.command)
  } finally {
    if (typingInterval) {
      clearInterval(typingInterval)
      await client.presence.sendChatstate(m.chat, { state: 'paused' }).catch(() => {})
    }
  }
}

export async function messageHandler(client) {
  const { temp: loadedPlugins } = await loadPlugins(PLUGINS_DIR)
  global.plugins = loadedPlugins
  watchPlugins(PLUGINS_DIR)

  console.log(`[MESSAGE] maxMessageAge = ${config.maxMessageAge} (0 = buang pesan offline)`)

  client.on('message', async (event) => {
    // Simpan media view-once ke memory SEBELUM filter offline.
    // Ini cuma cache (tidak membalas pesan), jadi aman walaupun pesan nanti dibuang.
    captureViewOnce(client, event)

    // 1. maxMessageAge = 0 -> buang semua pesan dari offline queue
    //    (pesan yang dikirim saat bot mati, dating saat bot baru nyala).
    const configuredAge = Number(config.maxMessageAge)
    const MAX_MESSAGE_AGE = Number.isFinite(configuredAge) ? configuredAge : 0

    const skewMs = Number(client?.getClockSkewMs?.()) || 0
    const serverNow = Math.floor((Date.now() + skewMs) / 1000)

    if (MAX_MESSAGE_AGE === 0 && event.offline === true) return

    // Waktu kirim asli stanza: event.timestampSeconds, atau baca attr `t` langsung dari raw node.
    const rawTimestamp =
      event.timestampSeconds ??
      event.messageTimestamp ??
      event.rawNode?.attrs?.t ??
      event.raw?.rawNode?.attrs?.t

    const messageTimestamp =
      typeof rawTimestamp === 'object' && rawTimestamp !== null
        ? Number(rawTimestamp.low ?? rawTimestamp)
        : Number(rawTimestamp)

    const now = Math.floor(Date.now() / 1000)
    const hasTimestamp = Number.isFinite(messageTimestamp) && messageTimestamp > 0

    if (MAX_MESSAGE_AGE === 0) {
      // 0 = buang semua pesan yang dikirim sebelum bot terhubung.
      // event.offline sering nggak diset oleh WA, jadi andalkan status connect
      // + timestamp server.
      const drop = (reason) => {
        console.log(
          `[MESSAGE] buang offline (${reason}) id=${event.key?.id ?? '-'} ` +
          `t=${hasTimestamp ? messageTimestamp : '-'} onlineSince=${onlineSince ?? 'null'}`
        )
        return
      }
      if (event.offline === true) return drop('event.offline')
      if (offlineResumeActive) return drop('offline resume')
      if (onlineSince === null) return drop('belum/habis connected')
      // Tanpa timestamp tidak bisa dibuktikan fresh -> buang juga.
      if (!hasTimestamp) return drop('tanpa timestamp')
      // Pakai waktu server (sudah dikoreksi skew), bukan waktu lokal VPS.
      if (
        messageTimestamp < onlineSince - 2 ||
        serverNow - messageTimestamp > 15
      ) return drop('timestamp sebelum connect')
    } else if (hasTimestamp) {
      if (now - messageTimestamp > MAX_MESSAGE_AGE) {
        return
      }
    } else if (event.offline === true) {
      return
    }

    // Simpan relasi LID <-> Nomor HP kontak secara otomatis
    const { lidJid, pnJid } = extractIdentityPair(event.key)
    if (lidJid && pnJid) {
      saveOrUpdateContact({ lidJid, pnJid, pushName: event.pushName })
    }

    const m = serializeMessage(event, client)
    if (!m) return

    logPesanMasuk(m)

    if (m.isGroup) {
      getGroupMetadata(m.chat, client).catch(() => {})

      const isViolated = await handleGroupMessage(m, client).catch((err) => {
        console.error(chalk.red('[GROUP HANDLER] Error:'), err?.message || err)
        return false
      })
      if (isViolated) return
    }

    if (m.command && claimCommand(m.id)) {
      await processCommand(m, client)
    }
  })
}

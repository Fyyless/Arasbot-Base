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

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PLUGINS_DIR = path.join(__dirname, '..', 'plugins')

const handledCommandIds = new Set()
const MAX_HANDLED_COMMANDS = 1000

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

  client.on('message', async (event) => {
    // 1. Filter Pesan Usang / Basi (Maksimal 1 Jam / 3600 Detik)
    // Mencegah bot membalas tumpukan pesan lama dari offline queue saat baru dinyalakan setelah offline berhari-hari.
    const MAX_MESSAGE_AGE = 3600 // 1 Jam
    const rawTimestamp =
      event.timestampSeconds ??
      event.messageTimestamp ??
      event.raw?.messageTimestamp

    const messageTimestamp =
      typeof rawTimestamp === 'object' && rawTimestamp !== null
        ? Number(rawTimestamp.low ?? rawTimestamp)
        : Number(rawTimestamp)

    if (Number.isFinite(messageTimestamp) && messageTimestamp > 0) {
      const now = Math.floor(Date.now() / 1000)
      if (now - messageTimestamp > MAX_MESSAGE_AGE) {
        // Langsung lewati: tidak diproses, tidak disimpan, tidak dibalas (hemat RAM & cegah spam)
        return
      }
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

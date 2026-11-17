// lib/rpg/combat.js

import { Button } from '../messageBuilder.js'
import sPR, { prepareSelectiveOptions } from '../sendPrivateRelay.js'
import { RAID_BOSSES, ITEMS, WORLD_MAPS, formatGold, canAccessMap, getMapLockDetails } from './catalog.js'
import { getPlayer, getPlayerStats, checkJailStatus, resolveRpgJid } from '../../db/rpg.js'
import { getPnJidByLid, saveOrUpdateContact } from '../../db/contacts.js'

// Sesi aktif di memori RAM
export const activeDungeons = new Map()      // key: playerJid
export const activeRaids = new Map()         // key: groupChatJid
export const activeDuels = new Map()         // key: targetJid
export const activeCoinflips = new Map()     // key: targetJid
export const activeDiceDuels = new Map()     // key: targetJid
export const activeBlackjacks = new Map()    // key: playerJid
export const activeSuits = new Map()         // key: sessionId
export const activeMines = new Map()         // key: playerJid
export const activeTreasureHunts = new Map() // key: playerJid
export const activeMapBosses = new Map()     // key: playerJid

export const RPG_FOOTER = 'Arasbot RPG • LeseX'

export function formatQuestNotice(completedQuests = []) {
  if (!Array.isArray(completedQuests) || completedQuests.length === 0) return ''
  const titles = completedQuests.map((q) => `*${q.title}*`).join(', ')
  return `\n\n📜 *Misi Harian Selesai:* ${titles} ➔ ketik \`.quest\` buat klaim!`
}

export function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

export function formatSection(title, rows = []) {
  const cleanRows = rows.filter(Boolean)
  if (cleanRows.length === 0) return ''
  return `${title}\n${cleanRows.map((r) => `> ◦ ${r}`).join('\n')}`
}

export function formatLevelUpBanner(lvRes) {
  if (!lvRes?.leveledUp) return ''
  return (
    `\n\n🎉 *LEVEL UP!*\n` +
    `> ◦ 🏅 *Level:* Lv.${lvRes.oldLevel} ➔ *Lv.${lvRes.newLevel}*\n` +
    `> ◦ ✨ *Efek:* Stat dasar naik & HP/Stamina pulih penuh!`
  )
}

/**
 * Mengisi footer tombol secara otomatis dengan daftar command yang bisa diketik manual
 */
export function applyCommandFooter(btn, fallback = RPG_FOOTER) {
  const cmds = (btn._buttons || [])
    .filter((b) => b.name === 'quick_reply')
    .map((b) => {
      try {
        return JSON.parse(b.buttonParamsJson).id
      } catch {
        return null
      }
    })
    .filter(Boolean)

  const unique = [...new Set(cmds)]
  btn.setFooter(unique.length ? `Ketik: ${unique.join('  •  ')}` : fallback)
  return btn
}

export const RPG_SPR_ENABLED = true

/**
 * Mengirim Button interaktif secara selektif (sPR) hanya ke target di Grup.
 * Otomatis fallback ke kirim normal jika di DM, toggle mati, atau relay gagal.
 */
export async function sendPrivateButton(btn, m, client, targets, options = {}) {
  const { publicIntro = null, publicMentions = null, ...sendOpts } = options
  const cardMentions = [
    ...new Set(
      [
        ...(Array.isArray(sendOpts.mentions) ? sendOpts.mentions : []),
        ...(Array.isArray(sendOpts.contextInfo?.mentionedJid) ? sendOpts.contextInfo.mentionedJid : [])
      ].filter(Boolean)
    )
  ]
  if (cardMentions.length > 0 && typeof btn?.setContextInfo === 'function') {
    btn.setContextInfo({ ...(btn._contextInfo || {}), mentionedJid: cardMentions })
  }
  const baseOpts = {
    quoted: m.raw,
    ...sendOpts,
    ...(cardMentions.length > 0 ? { mentions: cardMentions } : {})
  }
  if (!RPG_SPR_ENABLED || !m.isGroup) {
    return btn.send(m.chat, baseOpts)
  }

  const targetList = (Array.isArray(targets) ? targets : [targets]).filter(Boolean)
  let sentMsg

  try {
    if (targetList.length === 0) {
      sentMsg = await btn.send(m.chat, baseOpts)
    } else {
      const selectiveOpts = await prepareSelectiveOptions(client, m.chat, targetList, {
        ...baseOpts,
        interceptSelective: true
      })
      sentMsg = await btn.send(m.chat, selectiveOpts)
    }
  } catch (err) {
    console.warn('[RPG sPR] Fallback ke kirim normal:', err?.message || err)
    sentMsg = await btn.send(m.chat, baseOpts)
  }

  // Pesan pembuka ke member lain grup SAJA (mengecualikan user & lawan main)
  if (publicIntro && targetList.length > 0 && client?.message?.send) {
    const mentions = [...new Set((Array.isArray(publicMentions) ? publicMentions : targetList).filter(Boolean))]
    await new Promise((resolve) => setTimeout(resolve, 250))
    await sPR(
      client,
      m.chat,
      { type: 'text', text: publicIntro },
      {
        mode: 'exclude',
        target: targetList,
        targetMe: false,
        hideDecryptFail: true,
        quote: m.raw,
        mentions,
        interceptSelective: true
      }
    ).catch((err) => {
      console.warn('[RPG sPR Exclude Intro] Gagal kirim pembuka:', err?.message || err)
    })
  }

  return sentMsg
}

/**
 * Mengirim pesan Cooldown/Error RPG dengan info command manual + tombol retry baru
 */
export async function sendActionNotice(m, client, { title, text, cmd, buttons = [], privateTargets = null }) {
  const btn = new Button(client)
    .setTitle(title)
    .setBody(`${text}\n\n⌨️ *Perintah Manual:* \`${cmd}\``)

  for (const b of buttons) {
    btn.addReply(b.label, b.id, { icon: 'REVIEW' })
  }
  applyCommandFooter(btn)

  if (privateTargets) {
    return sendPrivateButton(btn, m, client, privateTargets)
  }
  return btn.send(m.chat, { quoted: m.raw })
}

const INTERACTIVE_REPLY_TYPES = new Set([
  'interactiveResponseMessage',
  'templateButtonReplyMessage',
  'buttonsResponseMessage',
  'listResponseMessage'
])

function normalizeCleanJid(jid) {
  if (!jid) return null
  const clean = String(jid).trim().split('/')[0].replace(/:\d+(?=@)/, '')
  return clean.includes('@') ? clean : `${clean}@s.whatsapp.net`
}

function isBotIdentity(jid, client) {
  const norm = normalizeCleanJid(jid)
  if (!norm) return false
  if (norm === '0@s.whatsapp.net') return true

  const creds = client?.getCredentials?.()
  const botIds = [creds?.meJid, creds?.meLid]
    .filter(Boolean)
    .map(normalizeCleanJid)
    .filter(Boolean)

  if (botIds.length === 0) return false
  if (botIds.includes(norm)) return true

  if (norm.endsWith('@lid')) {
    const resolved = getPnJidByLid(norm)
    if (resolved && botIds.includes(normalizeCleanJid(resolved))) return true
  }
  return false
}

/**
 * Me-resolve target player RPG secara aman dari mention, quoted reply, atau nomor HP (mengatasi @lid vs PN & abaikan reply ke pesan bot/button)
 */
export async function resolveRpgTarget(m, client, { fallbackSelf = false, args = [] } = {}) {
  const mentionCandidate = m.mentionedJid?.[0] || m.rawMentionedJid?.[0] || null
  let rawCandidate = mentionCandidate && !isBotIdentity(mentionCandidate, client) ? mentionCandidate : null

  if (!rawCandidate && m.quoted?.sender) {
    const isInteractiveClick = Boolean(m.isButtonReply) || INTERACTIVE_REPLY_TYPES.has(m.type)
    const isQuotedBot = Boolean(m.quoted?.fromMe) || isBotIdentity(m.quoted.sender, client) || isBotIdentity(m.quoted.rawParticipant, client)
    if (!isInteractiveClick && !isQuotedBot) {
      rawCandidate = m.quoted.sender
    }
  }

  if (!rawCandidate && Array.isArray(args)) {
    const mentionedSet = new Set(
      [...(m.rawMentionedJid || []), ...(m.mentionedJid || [])].map((j) => String(j).split(':')[0].split('@')[0])
    )
    for (const arg of args) {
      const stripped = String(arg || '').trim().replace(/^@/, '').replace(/^\+/, '')
      if (!stripped || mentionedSet.has(stripped)) continue
      // Hanya anggap argumen angka sebagai nomor HP target jika panjangnya >= 10 digit atau berawalan 08/62 (bukan nominal bet/jumlah)
      if (/^(08\d{7,12}|62\d{7,13}|[1-9]\d{9,14})$/.test(stripped)) {
        const pnDigits = stripped.startsWith('08') ? `62${stripped.slice(1)}` : stripped
        rawCandidate = `${pnDigits}@s.whatsapp.net`
        break
      }
    }
  }

  if (!rawCandidate) {
    return fallbackSelf ? resolveRpgJid(m.sender) : null
  }

  let clean = String(rawCandidate).trim().split('/')[0].replace(/:\d+(?=@)/, '')
  if (!clean.includes('@')) clean = `${clean}@s.whatsapp.net`

  if (clean.endsWith('@lid')) {
    const fromContacts = getPnJidByLid(clean)
    if (fromContacts && !fromContacts.endsWith('@lid')) {
      clean = fromContacts
    } else if (m.isGroup && typeof m.groupMetadata === 'function') {
      const meta = await m.groupMetadata().catch(() => null)
      const lidDigits = clean.split('@')[0]
      const participant = meta?.participants?.find((p) => {
        const ids = [p.jid, p.lid, p.id].filter(Boolean).map((v) => String(v).split(':')[0].split('@')[0])
        return ids.includes(lidDigits)
      })
      const pnRaw = participant?.phoneNumber || participant?.pn
      if (pnRaw) {
        const pnClean = String(pnRaw).trim().split('/')[0].replace(/:\d+(?=@)/, '')
        const pnJid = pnClean.includes('@') ? pnClean : `${pnClean}@s.whatsapp.net`
        if (!pnJid.endsWith('@lid')) {
          saveOrUpdateContact({ lidJid: clean, pnJid })
          clean = pnJid
        }
      }
    }
  }

  return resolveRpgJid(clean)
}

/**
 * Validasi apakah user sudah terdaftar di Guild Adventurer & tidak sedang dipenjara
 */
export async function ensurePlayer(m, client, { checkJail = false } = {}) {
  const player = getPlayer(m.sender)
  if (!player) {
    const btn = new Button(client)
      .setTitle('🏰 Adventurer Guild')
      .setBody(
        `H-eh @${m.sender.split('@')[0]}! Kamu belum terdaftar sebagai Adventurer tahu! 😤💢\n\n` +
        `Pilih *Class* kamu di bawah ini buat daftar dan klaim *Starter Pack* gratis!`
      )
      .addReply('🛡️ Daftar Warrior', '.daftar warrior', { icon: 'REVIEW' })
      .addReply('🗡️ Daftar Assassin', '.daftar assassin', { icon: 'REVIEW' })
      .addReply('🔮 Daftar Mage', '.daftar mage', { icon: 'REVIEW' })
      .addReply('🏹 Daftar Archer', '.daftar archer', { icon: 'REVIEW' })
      .addReply('📖 Info Class', '.rpg class', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    btn.setContextInfo({ mentionedJid: [m.sender] })
    await btn.send(m.chat, {
      quoted: m.raw,
      mentions: [m.sender],
      contextInfo: { mentionedJid: [m.sender] }
    })
    return null
  }

  if (checkJail) {
    const jail = checkJailStatus(m.sender)
    if (jail.jailed) {
      await m.reply(
        `🚔 *PENJARA GUILD*\n\n` +
        `B-Baka! Kamu masih ditahan gara-gara ketahuan merampok tahu! 😤⛓️\n` +
        `> ◦ ⏳ *Sisa Hukuman:* ${jail.remainingText}`
      )
      return null
    }
  }

  return getPlayerStats(m.sender)
}

/**
 * Menghitung serangan Player (Basic Attack atau Skill Class) + bantuan Pet Dragon
 */
export function calculatePlayerHit(stats, { useSkill = false, enemyDef = 10 } = {}) {
  const { classInfo, totalAtk, critRate, activePet } = stats
  const skill = classInfo.skill

  let mult = 1.0
  let bonusCrit = 0
  let effectiveDef = enemyDef
  let shieldTriggered = false
  let lifestealRatio = 0
  let maxHpHealRatio = 0

  if (useSkill) {
    mult = skill.mult
    if (skill.effect === 'crit_boost') bonusCrit = skill.critBonus ?? 50
    if (skill.effect === 'pierce_def') effectiveDef = Math.floor(enemyDef * (1 - (skill.pierceRatio ?? 0.6)))
    if (skill.effect === 'shield') shieldTriggered = true
    if (skill.effect === 'shield_heal') {
      shieldTriggered = true
      maxHpHealRatio = 0.12
    }
    if (skill.effect === 'lifesteal') lifestealRatio = skill.lifestealRatio ?? 0.25
  }

  const variance = 0.9 + Math.random() * 0.22
  const rawDmg = Math.max(5, (totalAtk * mult * variance) - (effectiveDef * 0.55))
  const isCrit = (Math.random() * 100) < (critRate + bonusCrit)
  const finalPlayerDmg = Math.max(5, Math.round(isCrit ? rawDmg * 1.65 : rawDmg))

  let petDmg = 0
  if (activePet && activePet.pet_id === 'dragon' && activePet.hunger > 10) {
    const dragonRatio = 0.20 + (activePet.level * 0.02)
    petDmg = Math.max(4, Math.round(totalAtk * dragonRatio))
  }

  const totalDmg = finalPlayerDmg + petDmg
  const healAmount =
    (lifestealRatio > 0 ? Math.round(finalPlayerDmg * lifestealRatio) : 0) +
    (maxHpHealRatio > 0 ? Math.round(stats.totalMaxHp * maxHpHealRatio) : 0)

  return {
    playerDmg: finalPlayerDmg,
    petDmg,
    totalDmg,
    isCrit,
    shieldTriggered,
    healAmount,
    skillName: useSkill ? `*${skill.name}*` : '*Serangan Biasa*'
  }
}

/**
 * Menghitung serangan balasan Monster ke Player
 */
export function calculateMonsterHit(monster, stats, shieldActive = false) {
  const { totalDef } = stats
  const variance = 0.88 + Math.random() * 0.25
  let dmg = Math.max(4, Math.round((monster.atk * variance) - (totalDef * 0.5)))

  if (shieldActive) {
    dmg = Math.max(2, Math.round(dmg * 0.5))
  }

  return dmg
}

/**
 * Roll hadiah dari tabel drop Dungeon
 */
export function rollDungeonRewards(floorData, stats) {
  const [minGold, maxGold] = floorData.rewards.gold
  const [minExp, maxExp] = floorData.rewards.exp

  let gold = randomInt(minGold, maxGold)
  const exp = randomInt(minExp, maxExp)

  if (stats.player.role === 'assassin') {
    gold = Math.round(gold * 1.15)
  }

  let luckBonus = 0
  if (stats.activePet && stats.activePet.pet_id === 'fox' && stats.activePet.hunger > 10) {
    luckBonus = 0.20 + (stats.activePet.level * 0.03)
  }

  const obtainedItems = {}
  for (const drop of floorData.rewards.drops) {
    if (Math.random() < (drop.chance + luckBonus)) {
      const qty = randomInt(drop.qty[0], drop.qty[1])
      obtainedItems[drop.id] = (obtainedItems[drop.id] || 0) + qty
    }
  }

  return { gold, exp, obtainedItems }
}

/**
 * Membuat sesi Boss Raid baru di grup
 */
export function spawnGroupRaid(chatJid, bossIndex = null) {
  const chosen = bossIndex !== null && RAID_BOSSES[bossIndex]
    ? RAID_BOSSES[bossIndex]
    : RAID_BOSSES[randomInt(0, RAID_BOSSES.length - 1)]

  const raid = {
    id: chosen.id,
    name: chosen.name,
    emoji: chosen.emoji,
    hp: chosen.maxHp,
    maxHp: chosen.maxHp,
    atk: chosen.atk,
    def: chosen.def,
    goldPool: chosen.goldPool,
    expPool: chosen.expPool,
    crateReward: chosen.crateReward,
    participants: new Map(),
    startedAt: Date.now()
  }

  activeRaids.set(chatJid, raid)
  return raid
}

export function formatDropList(itemsMap) {
  const entries = Object.entries(itemsMap).filter(([, qty]) => qty > 0)
  if (entries.length === 0) return '> ◦ _Tidak ada item tambahan_'
  return entries
    .map(([id, qty]) => {
      const meta = ITEMS[id]
      return meta
        ? `> ◦ ${meta.emoji} *${meta.name}:* x${qty}`
        : `> ◦ *${id}:* x${qty}`
    })
    .join('\n')
}

const MAP_ACTION_LABELS = {
  work: '💼 Kerja Harian (.kerja)',
  garden: '🌾 Kebun Herbal (.kebun/.tanam/.panen)',
  mine: '⛏️ Menambang (.nambang)',
  fish: '🎣 Memancing (.mancing)',
  hunt: '🏹 Berburu (.berburu)',
  chop: '🪓 Menebang (.nebang)',
  dungeon: '🏰 Dungeon (.dungeon)',
  raid: '🐲 World Boss Raid (.raid)'
}

export { canAccessMap, getMapLockDetails }

/**
 * Memvalidasi apakah aksi tertentu tersedia di Map player saat ini.
 * Jika tidak tersedia, kirim tombol pindah cepat ke Map yang mendukung aksi tersebut.
 */
export async function ensureMapAction(m, client, stats, actionKey) {
  const mapInfo = stats?.mapInfo || WORLD_MAPS[stats?.player?.current_map || 'desa_awal'] || WORLD_MAPS.desa_awal
  if (mapInfo.allowedActions?.includes(actionKey)) {
    return true
  }

  const label = MAP_ACTION_LABELS[actionKey] || actionKey
  const matchingMaps = Object.values(WORLD_MAPS)
    .filter((wm) => wm.allowedActions?.includes(actionKey))
    .sort((a, b) => Number(canAccessMap(stats.player, b)) - Number(canAccessMap(stats.player, a)))

  const mapLines = matchingMaps.map((wm) => {
    const unlocked = canAccessMap(stats.player, wm)
    const reqText = wm.allowIfRebirth ? `Min Lv.${wm.minLevel}/Rebirth` : `Min Lv.${wm.minLevel}`
    const costText = wm.travelCost > 0 ? formatGold(wm.travelCost) : 'Gratis'
    return `${wm.emoji} *${wm.name}* (${reqText} • ${costText}) — ${unlocked ? '✅ Siap pindah' : '🔒 Terkunci'}`
  })

  const btn = new Button(client)
    .setTitle('🗺️ Lokasi Map Tidak Cocok')
    .setBody(
      `Hmph! Kamu lagi di *${mapInfo.emoji} ${mapInfo.name}* — aksi *${label}* nggak tersedia di sini, baka! 😤\n\n` +
      formatSection('📌 *Wilayah yang Menyediakan Aksi Ini*', mapLines) +
      `\n\n💡 _Pilih salah satu tombol di bawah untuk langsung pindah map (instan tanpa tunggu)!_`
    )

  for (const wm of matchingMaps.slice(0, 3)) {
    btn.addReply(`${wm.emoji} Ke ${wm.name}`, `.map pindah ${wm.id}`, { icon: 'REVIEW' })
  }
  btn.addReply('🗺️ Lihat Semua Map', '.map', { icon: 'REVIEW' })
  applyCommandFooter(btn)

  await btn.send(m.chat, { quoted: m.raw })
  return false
}

/**
 * Mengambil nomor WhatsApp Bot (hanya digit PN) untuk membuat tautan DM rahasia 1-tap
 */
export function getBotPhoneNumber(client) {
  const creds =
    client?.getCredentials?.() ||
    client?.deps?.authClient?.getCurrentCredentials?.() ||
    null

  const candidates = [creds?.meJid].filter(Boolean)
  for (const raw of candidates) {
    const clean = String(raw).split('/')[0].replace(/:\d+(?=@)/, '')
    if (clean.endsWith('@lid')) continue
    const digits = clean.split('@')[0].replace(/[^\d]/g, '')
    if (/^\d{7,15}$/.test(digits)) return digits
  }
  return null
}

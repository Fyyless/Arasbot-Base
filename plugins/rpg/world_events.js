// plugins/rpg/world_events.js

import { Button } from '../../lib/messageBuilder.js'
import { ITEMS, WORLD_MAPS, formatGold } from '../../lib/rpg/catalog.js'
import {
  getPlayerStats,
  getItemCount,
  addItem,
  addItemsBatch,
  addGoldAndExp,
  updatePlayer,
  useToolDurability,
  checkRpgCooldown,
  setRpgCooldown,
  upsertPet,
  advanceQuestProgress,
  markMapBossDefeated
} from '../../db/rpg.js'
import {
  activeTreasureHunts,
  activeMapBosses,
  applyCommandFooter,
  calculateMonsterHit,
  calculatePlayerHit,
  ensurePlayer,
  formatDropList,
  formatLevelUpBanner,
  formatQuestNotice,
  formatSection,
  randomInt,
  sendActionNotice,
  sendPrivateButton
} from '../../lib/rpg/combat.js'

const DIG_COOLDOWN = 90 * 1000
const DIG_TTL = 4 * 60 * 1000
const DIG_COORDS = ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3']

function parseDigCoord(raw) {
  if (!raw) return -1
  const clean = String(raw).trim().toUpperCase()
  const idx = DIG_COORDS.indexOf(clean)
  if (idx !== -1) return idx
  if (/^[1-9]$/.test(clean)) return parseInt(clean, 10) - 1
  return -1
}

function rollTreasurePool(pool = [], foxLuck = 0) {
  const weighted = pool.map((entry, idx) => {
    const isRare = !entry.gold && idx >= Math.floor(pool.length / 2)
    return { entry, w: entry.weight * (isRare ? (1 + foxLuck) : 1) }
  })
  const total = weighted.reduce((acc, x) => acc + x.w, 0)
  let r = Math.random() * total
  for (const item of weighted) {
    r -= item.w
    if (r <= 0) return item.entry
  }
  return pool[0]
}

function renderDigGrid(session, revealAll = false) {
  const colHeader = '⬛ 1️⃣ 2️⃣ 3️⃣'
  const rowLabels = ['🅰️', '🅱️', '🇨']
  const lines = [colHeader]

  for (let r = 0; r < 3; r++) {
    const cells = []
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c
      const state = session.revealed.get(idx)
      if (state) {
        cells.push(state)
      } else if (revealAll && session.traps.has(idx)) {
        cells.push(session.trapEmoji || '💣')
      } else if (revealAll) {
        cells.push('💎')
      } else {
        cells.push('⬜')
      }
    }
    lines.push(`${rowLabels[r]} ${cells.join(' ')}`)
  }
  return lines.join('\n')
}

function formatBagSummary(bag) {
  const lines = []
  if (bag.gold > 0) lines.push(`> ◦ 🪙 *Gold Sementara:* ${formatGold(bag.gold)}`)
  const entries = Object.entries(bag.items || {}).filter(([, q]) => q > 0)
  if (entries.length > 0) {
    lines.push(formatDropList(bag.items))
  }
  if (lines.length === 0) return '> ◦ _Belum ada harta yang tergali_'
  return lines.join('\n')
}

function buildDigHud(client, session, stats, extraNote = '') {
  const { mapInfo, player } = stats
  const safeTotal = 9 - session.traps.size
  const noteBlock = extraNote ? `\n\n📌 _${extraNote}_` : ''

  const btn = new Button(client)
    .setTitle(`⛏️ ${mapInfo.treasureHunt.title}`)
    .setBody(
      `Gali petak *3x3* di *${mapInfo.emoji} ${mapInfo.name}* dan *Bawa Kabur Loot* kapan saja sebelum kena *${session.trapEmoji} ${session.trapName}*!\n\n` +
      `${renderDigGrid(session, false)}\n\n` +
      `📊 *Progres:* ${session.revealedSafe}/${safeTotal} Petak Aman  •  ⚠️ *Jebakan:* ${session.traps.size}${session.dogShield ? '  •  🐕 *Perisai Aktif!*' : ''}\n\n` +
      `🎒 *Kantong Loot Sementara*\n${formatBagSummary(session.bag)}` +
      noteBlock
    )

  const sel = btn.addSelection('⛏️ Pilih Petak Galian').makeSection('Pilih Koordinat Petak', 'Gali')
  for (let i = 0; i < 9; i++) {
    if (!session.revealed.has(i)) {
      sel.makeRow('', `⛏️ Gali Petak ${DIG_COORDS[i]}`, `Buka koordinat ${DIG_COORDS[i]}`, `.gali ${DIG_COORDS[i]}`)
    }
  }

  if (session.revealedSafe > 0) {
    btn.addReply('🎒 Bawa Kabur Loot', '.gali ambil', { icon: 'REVIEW' })
  }
  btn.addReply('🗺️ Info Map', '.map', { icon: 'REVIEW' })
  applyCommandFooter(btn)
  return btn
}

async function settleDigCashout(m, client, session, stats, reasonNote = '') {
  const { player, mapInfo, activePet } = stats
  activeTreasureHunts.delete(player.jid)

  const goldEarned = session.bag.gold || 0
  const expEarned = 35 + (session.revealedSafe * 24)
  if (Object.keys(session.bag.items || {}).length > 0) {
    addItemsBatch(player.jid, session.bag.items)
  }
  if (activePet && activePet.hunger > 0) {
    upsertPet(player.jid, activePet.pet_id, activePet.level, activePet.exp + 8, Math.max(0, activePet.hunger - 2))
  }
  const lvRes = addGoldAndExp(player.jid, goldEarned, expEarned)
  const completed = advanceQuestProgress(player.jid, 'expedition', 1)

  const btn = new Button(client)
    .setTitle(`🎒 Loot ${mapInfo.name} Diamankan!`)
    .setBody(
      `${reasonNote || `Mantap! *${player.name}* berhasil membawa kabur semua hasil galian dari *${mapInfo.emoji} ${mapInfo.name}*!`}\n\n` +
      `${renderDigGrid(session, true)}\n\n` +
      `🎁 *Harta Karun Diamankan*\n${formatBagSummary(session.bag)}\n> ◦ ✨ *Bonus EXP:* +${lvRes?.expGain ?? expEarned} EXP` +
      formatLevelUpBanner(lvRes) +
      formatQuestNotice(completed)
    )
    .addReply('🎒 Buka Tas', '.inv', { icon: 'REVIEW' })
    .addReply('🧭 Ekspedisi', '.ekspedisi', { icon: 'REVIEW' })
    .addReply('🗺️ Peta Dunia', '.map', { icon: 'REVIEW' })
  applyCommandFooter(btn)

  return btn.send(m.chat, { quoted: m.raw })
}

function buildMapBossHud(client, session, stats) {
  const { player, classInfo, totalMaxHp } = stats
  const boss = session.boss
  const hpPct = Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))

  const btn = new Button(client)
    .setTitle(`${boss.emoji} Penjaga: ${boss.name}`)
    .setBody(
      `⏱️ *Giliran Ke-${session.turn}* • 📍 *${stats.mapInfo.emoji} ${stats.mapInfo.name}*\n\n` +
      formatSection(`${boss.emoji} *${boss.name}*`, [
        `❤️ *HP Boss:* ${boss.hp}/${boss.maxHp} (${hpPct}%)`,
        `⚔️ *ATK:* ${boss.atk}  •  🛡️ *DEF:* ${boss.def}`
      ]) +
      `\n\n` +
      formatSection(`👤 *${player.name}* (${classInfo.emoji} ${classInfo.name})`, [
        `❤️ *HP Kamu:* ${player.hp}/${totalMaxHp}`,
        `⚡ *Stamina:* ${player.stamina}/${player.max_stamina}`,
        `🔥 *Skill:* ${classInfo.skill.name} (${classInfo.skill.staminaCost}⚡)`
      ]) +
      `\n\n` +
      formatSection('📜 *Log Pertarungan*', session.logs.slice(-2))
    )
    .addReply('⚔️ Serang', '.penjaga serang', { icon: 'REVIEW' })
    .addReply(`${classInfo.skill.emoji} Skill`, '.penjaga skill', { icon: 'REVIEW' })
    .addReply('🧪 Potion', '.penjaga heal', { icon: 'REVIEW' })
    .addReply('🏃 Kabur', '.penjaga kabur', { icon: 'REVIEW' })
  return applyCommandFooter(btn)
}

export async function handleMapBossTurn(m, client, stats, action = 'attack') {
  const { player, classInfo, tools, totalMaxHp, mapInfo } = stats
  const session = activeMapBosses.get(player.jid)

  if (!session) {
    return m.reply('Kamu tidak sedang bertarung melawan Penjaga Wilayah! Ketik *.penjaga* untuk mengecek.')
  }

  if (action === 'run' || action === 'kabur') {
    activeMapBosses.delete(player.jid)
    return m.reply(`🏃 Kamu mundur dari hadapan *${session.boss.emoji} ${session.boss.name}*! Persiapkan diri sebelum menantang lagi!`)
  }

  if (action === 'heal') {
    const pOwned = getItemCount(player.jid, 'potion')
    const mpOwned = getItemCount(player.jid, 'mega_potion')
    if (pOwned <= 0 && mpOwned <= 0) {
      return sendActionNotice(m, client, {
        title: '🧪 Potion Habis',
        text: 'Stok *HP Potion* habis! Pilih serang atau kabur!',
        cmd: '.penjaga serang',
        buttons: [
          { label: '⚔️ Serang Biasa', id: '.penjaga serang' },
          { label: '🏃 Kabur', id: '.penjaga kabur' }
        ],
        privateTargets: [player.jid, m.sender]
      })
    }

    const useMega = pOwned <= 0 && mpOwned > 0
    const itemKey = useMega ? 'mega_potion' : 'potion'
    const baseHeal = useMega ? 280 : 90
    const healed = Math.round(baseHeal * (player.role === 'mage' ? 1.35 : 1.0))

    addItem(player.jid, itemKey, -1)
    const grazeDmg = Math.max(2, Math.round(calculateMonsterHit(session.boss, stats, true) * 0.6))
    const newHp = Math.max(1, Math.min(totalMaxHp, player.hp + healed - grazeDmg))
    updatePlayer(player.jid, { hp: newHp })

    session.turn += 1
    session.shieldActive = false
    session.logs = [
      `🧪 Minum *${ITEMS[itemKey].name}* (+${healed} HP)`,
      `${session.boss.emoji} *${session.boss.name}* menyerang *-${grazeDmg} HP*`
    ]

    const refreshed = getPlayerStats(player.jid)
    const hud = buildMapBossHud(client, session, refreshed)
    return sendPrivateButton(hud, m, client, [player.jid, m.sender])
  }

  const useSkill = action === 'skill'
  if (useSkill && player.stamina < classInfo.skill.staminaCost) {
    return sendActionNotice(m, client, {
      title: '⚡ Stamina Tidak Cukup',
      text: `Butuh *${classInfo.skill.staminaCost}⚡* untuk memakai *${classInfo.skill.name}* (Sisa: *${player.stamina}⚡*)!`,
      cmd: '.penjaga serang',
      buttons: [
        { label: '⚔️ Serang Biasa', id: '.penjaga serang' },
        { label: '🧪 Minum Potion', id: '.penjaga heal' },
        { label: '🏃 Kabur', id: '.penjaga kabur' }
      ],
      privateTargets: [player.jid, m.sender]
    })
  }

  const hit = calculatePlayerHit(stats, { useSkill, enemyDef: session.boss.def })
  session.boss.hp = Math.max(0, session.boss.hp - hit.totalDmg)
  const newStam = useSkill ? Math.max(0, player.stamina - classInfo.skill.staminaCost) : player.stamina

  // VICTORY
  if (session.boss.hp <= 0) {
    activeMapBosses.delete(player.jid)
    const bossCfg = WORLD_MAPS[session.mapId]?.guardianBoss || session.boss
    setRpgCooldown(player.jid, `map_boss_${bossCfg.id}`)

    useToolDurability(player.jid, 'weapon', 2)
    useToolDurability(player.jid, 'armor', 2)
    updatePlayer(player.jid, {
      hp: Math.min(totalMaxHp, player.hp + hit.healAmount),
      stamina: newStam,
      wins: (player.wins || 0) + 1
    })

    const { firstClear } = markMapBossDefeated(player.jid, bossCfg.id)
    const lootMap = { [bossCfg.dropId]: firstClear ? 2 : 1 }
    if (firstClear && bossCfg.firstClearCrate) {
      lootMap[bossCfg.firstClearCrate] = 1
    }

    addItemsBatch(player.jid, lootMap)
    const lvRes = addGoldAndExp(player.jid, bossCfg.rewardGold, bossCfg.rewardExp)
    const quests = advanceQuestProgress(player.jid, 'dungeon', 1)

    const unlockedMapMeta = bossCfg.unlocksMap ? WORLD_MAPS[bossCfg.unlocksMap] : null
    const unlockBanner = firstClear && unlockedMapMeta
      ? `\n\n🔓 *WILAYAH BARU TERBUKA!*\n> ◦ Akses ke *${unlockedMapMeta.emoji} ${unlockedMapMeta.name}* kini terbuka untukmu!`
      : ''

    const btn = new Button(client)
      .setTitle(`🏆 Penjaga ${bossCfg.name} Dikalahkan!`)
      .setBody(
        `${hit.skillName} dari *${player.name}* merobohkan *${bossCfg.emoji} ${bossCfg.name}*${firstClear ? ' *(First Clear! ✨)*' : ''}! 🔥\n\n` +
        formatSection('🎁 *Hadiah Penjaga*', [
          `🪙 *Gold:* +${formatGold(lvRes?.goldGain ?? bossCfg.rewardGold)}`,
          `✨ *EXP:* +${lvRes?.expGain ?? bossCfg.rewardExp} EXP`
        ]) +
        `\n\n📦 *Loot Boss*\n${formatDropList(lootMap)}` +
        unlockBanner +
        formatLevelUpBanner(lvRes) +
        formatQuestNotice(quests)
      )

    if (unlockedMapMeta) {
      btn.addReply(`${unlockedMapMeta.emoji} Ke ${unlockedMapMeta.name}`, `.map pindah ${unlockedMapMeta.id}`, { icon: 'REVIEW' })
    }
    btn.addReply('🗺️ Peta Dunia', '.map', { icon: 'REVIEW' })
    btn.addReply('🧪 Heal', '.heal', { icon: 'REVIEW' })
    applyCommandFooter(btn)
    return btn.send(m.chat, { quoted: m.raw })
  }

  // COUNTER ATTACK
  const shieldNow = hit.shieldTriggered || session.shieldActive
  const bossDmg = calculateMonsterHit(session.boss, stats, shieldNow)
  const nextHp = player.hp + hit.healAmount - bossDmg

  if (nextHp <= 0) {
    activeMapBosses.delete(player.jid)
    const penaltyGold = Math.min(500, Math.floor(player.gold * 0.10))
    updatePlayer(player.jid, {
      hp: 20,
      stamina: newStam,
      gold: Math.max(0, player.gold - penaltyGold)
    })

    const btn = new Button(client)
      .setTitle('💀 Tumbang Melawan Penjaga')
      .setBody(
        `Aduh! *${session.boss.emoji} ${session.boss.name}* terlalu tangguh kali ini! 😤\n\n` +
        formatSection('🚑 *Evakuasi*', [
          `💥 *Serangan Terakhir:* -${bossDmg} HP`,
          `💸 *Biaya Medis:* -${formatGold(penaltyGold)}`,
          `❤️ *HP Tersisa:* 20/${totalMaxHp}`
        ])
      )
      .addReply('🧪 Heal', '.heal', { icon: 'REVIEW' })
      .addReply('🔨 Upgrade Alat', '.upgrade', { icon: 'REVIEW' })
    applyCommandFooter(btn)
    return btn.send(m.chat, { quoted: m.raw })
  }

  updatePlayer(player.jid, { hp: Math.min(totalMaxHp, nextHp), stamina: newStam })
  session.turn += 1
  session.shieldActive = hit.shieldTriggered
  session.logs = [
    `🗡️ ${hit.skillName}${hit.isCrit ? ' *Crit!*' : ''} ➔ *-${hit.totalDmg} HP*${hit.petDmg > 0 ? ` (+${hit.petDmg} Naga)` : ''}`,
    `${session.boss.emoji} *${session.boss.name}* membalas ➔ *-${bossDmg} HP*${shieldNow ? ' (Perisai 50%)' : ''}`
  ]

  const refreshed = getPlayerStats(player.jid)
  const hud = buildMapBossHud(client, session, refreshed)
  return sendPrivateButton(hud, m, client, [player.jid, m.sender])
}

export default {
  command: 'gali',
  alias: ['harta', 'treasure', 'dig', 'npc', 'tokomap', 'pedagang', 'merchant', 'penjaga', 'bossmap', 'guardian'],
  category: 'rpg',
  description: 'Fitur Wilayah Map: Berburu Harta Karun 3x3 (.gali), Toko NPC Lokal (.npc), & Boss Penjaga Map (.penjaga)',

  async execute(m, { client, args }) {
    const cmd = m.command
    const sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, client, { checkJail: true })
    if (!stats) return

    const { player, mapInfo, tools, totalMaxHp, activePet, defeatedBosses } = stats

    // 1. MERCHANT & FASILITAS EKSKLUSIF MAP (.npc / .tokomap / .pedagang / .merchant)
    if (['npc', 'tokomap', 'pedagang', 'merchant'].includes(cmd)) {
      const npc = mapInfo.merchant
      if (!npc) return m.reply('Belum ada NPC pedagang di wilayah ini.')

      if (['tukar', 'beli', 'buy', 'trade'].includes(sub)) {
        const offerId = (args[1] || '').toLowerCase()
        const offer = npc.offers.find((o, idx) => o.id === offerId || String(idx + 1) === offerId)
        if (!offer) {
          return m.reply(`Penawaran tidak ditemukan di *${npc.emoji} ${npc.name}*! Ketik *.npc* buat melihat daftarnya.`)
        }

        if (offer.payGold && player.gold < offer.payGold) {
          return m.reply(`Dompetmu kurang! Butuh *${formatGold(offer.payGold)}*, saldomu cuma *${formatGold(player.gold)}*.`)
        }

        if (offer.payItems) {
          for (const [reqId, reqQty] of Object.entries(offer.payItems)) {
            const owned = getItemCount(player.jid, reqId)
            if (owned < reqQty) {
              const itemMeta = ITEMS[reqId]
              return m.reply(`Bahan barter kurang! Butuh *${reqQty}x ${itemMeta?.emoji || ''} ${itemMeta?.name || reqId}*, kamu baru punya *${owned}x*.`)
            }
          }
          for (const [reqId, reqQty] of Object.entries(offer.payItems)) {
            addItem(player.jid, reqId, -reqQty)
          }
        }

        if (offer.payGold) {
          updatePlayer(player.jid, { gold: player.gold - offer.payGold })
        }

        addItemsBatch(player.jid, offer.giveItems)
        const refreshed = getPlayerStats(player.jid)

        const btn = new Button(client)
          .setTitle(`${npc.emoji} Transaksi NPC Berhasil`)
          .setBody(
            `Berhasil bertransaksi dengan *${npc.name}* di *${mapInfo.emoji} ${mapInfo.name}*!\n\n` +
            `📦 *Item Diterima*\n${formatDropList(offer.giveItems)}\n\n` +
            `👛 *Sisa Dompet:* ${formatGold(refreshed.player.gold)}`
          )
          .addReply(`${npc.emoji} Lihat NPC Lagi`, '.npc', { icon: 'REVIEW' })
          .addReply('🎒 Buka Tas', '.inv', { icon: 'REVIEW' })
          .addReply('🗺️ Pindah Map', '.map', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const offerLines = npc.offers.map((o, i) => {
        const priceStr = o.payGold
          ? `🪙 *${formatGold(o.payGold)}*`
          : Object.entries(o.payItems || {}).map(([id, q]) => {
            const meta = ITEMS[id]
            const owned = getItemCount(player.jid, id)
            return `${meta?.emoji || ''}${meta?.name || id} x${q} _(Punya: ${owned})_`
          }).join(' + ')

        return `${i + 1}. *${o.name}* ➔ ${priceStr}\n    _${o.desc}_`
      })

      const btn = new Button(client)
        .setTitle(`${npc.emoji} ${npc.name} (${mapInfo.name})`)
        .setBody(
          `_"${npc.greeting}"_\n\n` +
          `📍 *Wilayah:* ${mapInfo.emoji} ${mapInfo.name}  •  👛 *Dompet:* ${formatGold(player.gold)}\n\n` +
          formatSection('🛒 *Penawaran Eksklusif Wilayah Ini*', offerLines) +
          `\n\n💡 _Tiap Map punya NPC & penawaran berbeda — pindah map untuk cek stok lainnya!_`
        )

      const sel = btn.addSelection(`${npc.emoji} Pilih Penawaran`).makeSection(npc.name, 'Beli/Barter')
      for (const o of npc.offers) {
        sel.makeRow('', `${npc.emoji} ${o.name}`, o.desc, `.npc tukar ${o.id}`)
      }
      for (const o of npc.offers.slice(0, 2)) {
        btn.addReply(`${npc.emoji} ${o.name}`, `.npc tukar ${o.id}`, { icon: 'REVIEW' })
      }
      btn.addReply('🗺️ Peta Dunia', '.map', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 2. PENJAGA WILAYAH / MAP BOSS (.penjaga / .bossmap / .guardian)
    if (['penjaga', 'bossmap', 'guardian'].includes(cmd)) {
      const bossCfg = mapInfo.guardianBoss
      let session = activeMapBosses.get(player.jid)

      if (['run', 'kabur'].includes(sub)) {
        return handleMapBossTurn(m, client, stats, 'run')
      }
      if (['heal', 'potion'].includes(sub)) {
        return handleMapBossTurn(m, client, stats, 'heal')
      }
      if (['attack', 'serang', 'skill'].includes(sub)) {
        return handleMapBossTurn(m, client, stats, sub === 'skill' ? 'skill' : 'attack')
      }

      if (session) {
        const hud = buildMapBossHud(client, session, stats)
        return sendPrivateButton(hud, m, client, [player.jid, m.sender])
      }

      const alreadyDefeated = defeatedBosses.includes(bossCfg.id)

      if (['tantang', 'start', 'fight', 'mulai', 'lawan'].includes(sub)) {
        if (alreadyDefeated) {
          const cd = checkRpgCooldown(player.jid, `map_boss_${bossCfg.id}`, bossCfg.cooldownMs || 4 * 60 * 1000)
          if (cd.onCooldown) {
            return sendActionNotice(m, client, {
              title: '⏳ Penjaga Sedang Memulihkan Diri',
              text: `${bossCfg.emoji} *${bossCfg.name}* baru aja dikalahkan! Tunggu *${cd.remainingText}* untuk menantang ulang.`,
              cmd: '.penjaga fight',
              buttons: [
                { label: '👹 Coba Lagi', id: '.penjaga fight' },
                { label: '🗺️ Pindah Map', id: '.map' }
              ]
            })
          }
        }

        if (player.hp <= 25) {
          return sendActionNotice(m, client, {
            title: '❤️ Darah Terlalu Tipis',
            text: `Darahmu tersisa *${player.hp}/${totalMaxHp} HP*! Pulihkan dulu sebelum menantang Penjaga Wilayah!`,
            cmd: '.heal',
            buttons: [
              { label: '🧪 Minum Potion', id: '.heal potion 1' },
              { label: '🏥 Menu Heal', id: '.heal' }
            ]
          })
        }

        const STAM_COST = 18
        if (player.stamina < STAM_COST) {
          return sendActionNotice(m, client, {
            title: '⚡ Stamina Kurang',
            text: `Butuh *${STAM_COST}⚡ Stamina* buat menantang ${bossCfg.name} (Sisa: *${player.stamina}⚡*)!`,
            cmd: '.heal energy_drink 1',
            buttons: [
              { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
              { label: '🧪 Menu Heal', id: '.heal' }
            ]
          })
        }

        if (tools.weapon.durability <= 0) {
          return sendActionNotice(m, client, {
            title: '💥 Senjata Rusak',
            text: 'Senjatamu rusak! Perbaiki dulu di *.repair weapon*!',
            cmd: '.repair weapon',
            buttons: [{ label: '🔧 Repair Senjata', id: '.repair weapon' }]
          })
        }

        updatePlayer(player.jid, { stamina: player.stamina - STAM_COST })
        session = {
          mapId: mapInfo.id,
          turn: 1,
          shieldActive: false,
          boss: { ...bossCfg, maxHp: bossCfg.hp },
          logs: [`⚠️ *${bossCfg.emoji} ${bossCfg.name}* menghadang jalanmu di *${mapInfo.name}*!`],
          startedAt: Date.now()
        }
        activeMapBosses.set(player.jid, session)

        const hud = buildMapBossHud(client, session, getPlayerStats(player.jid))
        return sendPrivateButton(hud, m, client, [player.jid, m.sender], {
          publicIntro: `👹 @${player.jid.split('@')[0]} menantang Penjaga Wilayah *${bossCfg.emoji} ${bossCfg.name}* di *${mapInfo.name}*! _(Duel berjalan privat 🔒)_`,
          publicMentions: [player.jid]
        })
      }

      // Dashboard Penjaga Wilayah (.penjaga)
      const unlockMeta = bossCfg.unlocksMap ? WORLD_MAPS[bossCfg.unlocksMap] : null
      const crateMeta = ITEMS[bossCfg.firstClearCrate]
      const dropMeta = ITEMS[bossCfg.dropId]

      const btn = new Button(client)
        .setTitle(`${bossCfg.emoji} Penjaga Wilayah: ${mapInfo.name}`)
        .setBody(
          `Kalahkan Penjaga Wilayah di tiap map untuk mendapat hadiah besar & membuka akses wilayah lanjutan! 😤⚔️\n\n` +
          formatSection(`${bossCfg.emoji} *${bossCfg.name}*`, [
            `❤️ *HP:* ${bossCfg.hp}  •  ⚔️ *ATK:* ${bossCfg.atk}  •  🛡️ *DEF:* ${bossCfg.def}`,
            `🎯 *Rekomendasi:* Lv.${bossCfg.minRecLevel}+`,
            `📌 *Statusmu:* ${alreadyDefeated ? '✅ Sudah Dikalahkan _(Bisa farming ulang)_' : '⚔️ Belum Dikalahkan'}`
          ]) +
          `\n\n` +
          formatSection('🎁 *Hadiah Kemenangan*', [
            `🪙 *Gold & EXP:* +${formatGold(bossCfg.rewardGold)} & +${bossCfg.rewardExp} EXP`,
            `📦 *Bonus First Clear:* 1x ${crateMeta?.emoji || '📦'} ${crateMeta?.name || bossCfg.firstClearCrate}`,
            `🎁 *Drop Pasti:* ${dropMeta?.emoji || ''} ${dropMeta?.name || bossCfg.dropId}`,
            unlockMeta ? `🔓 *Membuka Akses:* ${unlockedOrLabel(unlockMeta)}` : null
          ])
        )
        .addReply(`⚔️ Tantang ${bossCfg.name}`, '.penjaga fight', { icon: 'REVIEW' })
        .addReply('🧪 Heal Dulu', '.heal', { icon: 'REVIEW' })
        .addReply('🗺️ Peta Dunia', '.map', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 3. BERBURU HARTA KARUN PER MAP 3x3 (.gali / .harta / .treasure / .dig)
    let session = activeTreasureHunts.get(player.jid)
    if (session && Date.now() > session.expiresAt) {
      activeTreasureHunts.delete(player.jid)
      session = null
    }

    if (['ambil', 'cashout', 'kabur', 'selesai'].includes(sub)) {
      if (!session) return m.reply('Kamu tidak punya sesi galian harta karun yang aktif! Mulai pakai *.gali*!')
      if (session.revealedSafe <= 0) {
        return m.reply('Gali minimal 1 petak dulu sebelum membawa kabur loot-nya, baka! 😤')
      }
      return settleDigCashout(m, client, session, stats)
    }

    const coordIdx = parseDigCoord(sub || args[0])
    if (coordIdx !== -1) {
      if (!session) {
        return m.reply('Belum ada papan galian aktif! Ketik *.gali* dulu untuk membuka spot harta karun!')
      }
      if (session.mapId !== mapInfo.id) {
        activeTreasureHunts.delete(player.jid)
        return m.reply('Lokasi Map kamu sudah berubah! Ketik *.gali* ulang di wilayah sekarang.')
      }
      if (session.revealed.has(coordIdx)) {
        const hud = buildDigHud(client, session, stats, `Petak ${DIG_COORDS[coordIdx]} sudah digali! Pilih petak lain.`)
        return sendPrivateButton(hud, m, client, [player.jid, m.sender])
      }

      // Kena Jebakan!
      if (session.traps.has(coordIdx)) {
        if (session.dogShield) {
          session.dogShield = false
          session.revealed.set(coordIdx, '🛡️')
          const hud = buildDigHud(
            client,
            session,
            stats,
            `NYARIS! Petak ${DIG_COORDS[coordIdx]} berisi *${session.trapEmoji} ${session.trapName}*, tapi *🐕 Anjing Penjaga* menahan jebakannya!`
          )
          return sendPrivateButton(hud, m, client, [player.jid, m.sender])
        }

        // Jebakan meledak -> seluruh loot di kantong sementara hangus!
        session.revealed.set(coordIdx, '💥')
        activeTreasureHunts.delete(player.jid)

        const trapCfg = WORLD_MAPS[session.mapId].treasureHunt
        const dmg = randomInt(trapCfg.trapDmg[0], trapCfg.trapDmg[1])
        const nextHp = Math.max(1, player.hp - dmg)
        updatePlayer(player.jid, { hp: nextHp })

        const btn = new Button(client)
          .setTitle(`💥 Kena ${session.trapName}!`)
          .setBody(
            `Aduh! Petak *${DIG_COORDS[coordIdx]}* ternyata berisi *${session.trapEmoji} ${session.trapName}*! Semua harta di kantong sementara ikut tertimbun! 😤💸\n\n` +
            `${renderDigGrid(session, true)}\n\n` +
            `❤️ *Luka Jebakan:* -${dmg} HP (Sisa: ${nextHp}/${totalMaxHp})`
          )
          .addReply('🗺️ Peta Dunia', '.map', { icon: 'REVIEW' })
          .addReply('🧪 Heal', '.heal', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      // Petak Aman -> Roll Harta Karun Wilayah!
      const huntCfg = WORLD_MAPS[session.mapId].treasureHunt
      const petActive = activePet && activePet.hunger > 10 ? activePet : null
      const foxLuck = petActive?.pet_id === 'fox' ? (0.20 + (petActive.level * 0.03)) : 0
      const prize = rollTreasurePool(huntCfg.pool, foxLuck)

      let foundLabel = ''
      if (prize.gold) {
        const g = randomInt(prize.gold[0], prize.gold[1])
        session.bag.gold += g
        session.revealed.set(coordIdx, '🪙')
        foundLabel = `🪙 +${formatGold(g)}`
      } else if (prize.id) {
        const qty = randomInt(prize.qty[0], prize.qty[1])
        session.bag.items[prize.id] = (session.bag.items[prize.id] || 0) + qty
        session.revealed.set(coordIdx, '💎')
        const meta = ITEMS[prize.id]
        foundLabel = `${meta?.emoji || '💎'} ${meta?.name || prize.id} x${qty}`
      }

      session.revealedSafe += 1
      const safeTotal = 9 - session.traps.size
      if (session.revealedSafe >= safeTotal) {
        return settleDigCashout(
          m,
          client,
          session,
          stats,
          `✨ *SAPU BERSIH!* Seluruh ${safeTotal} petak aman berhasil digali!`
        )
      }

      const hud = buildDigHud(client, session, stats, `Petak ${DIG_COORDS[coordIdx]} berisi *${foundLabel}*! Lanjut gali atau amankan loot?`)
      return sendPrivateButton(hud, m, client, [player.jid, m.sender])
    }

    // Jika masih ada sesi .gali aktif, tampilkan kembali papannya
    if (session) {
      const hud = buildDigHud(client, session, stats)
      return sendPrivateButton(hud, m, client, [player.jid, m.sender])
    }

    // Mulai Sesi .gali Baru di Map Saat Ini
    const huntCfg = mapInfo.treasureHunt
    const cd = checkRpgCooldown(player.jid, 'treasure_hunt', DIG_COOLDOWN)
    if (cd.onCooldown) {
      return sendActionNotice(m, client, {
        title: '⏳ Spot Galian Masih Kosong',
        text: `Spot harta karun di *${mapInfo.emoji} ${mapInfo.name}* baru aja kamu gali! Tunggu *${cd.remainingText}* atau pindah ke Map lain!`,
        cmd: '.gali',
        buttons: [
          { label: '⛏️ Cek Lagi', id: '.gali' },
          { label: '🧭 Ekspedisi', id: '.ekspedisi' },
          { label: '🗺️ Pindah Map', id: '.map' }
        ]
      })
    }

    if (player.stamina < huntCfg.staminaCost) {
      return sendActionNotice(m, client, {
        title: '⚡ Stamina Habis',
        text: `Butuh *${huntCfg.staminaCost}⚡ Stamina* untuk menggali harta karun di *${mapInfo.name}* (Sisa: *${player.stamina}⚡*)!`,
        cmd: '.heal energy_drink 1',
        buttons: [
          { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
          { label: '🧪 Menu Heal', id: '.heal' }
        ]
      })
    }

    if (player.hp <= 25) {
      return sendActionNotice(m, client, {
        title: '❤️ Darah Terlalu Tipis',
        text: `Darahmu tinggal *${player.hp}/${totalMaxHp} HP*! Sembuhkan dulu sebelum menggali spot penuh jebakan!`,
        cmd: '.heal potion 1',
        buttons: [
          { label: '🧪 Minum Potion', id: '.heal potion 1' },
          { label: '🏥 Menu Heal', id: '.heal' }
        ]
      })
    }

    setRpgCooldown(player.jid, 'treasure_hunt')
    updatePlayer(player.jid, { stamina: player.stamina - huntCfg.staminaCost })

    const indices = [0, 1, 2, 3, 4, 5, 6, 7, 8]
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[indices[i], indices[j]] = [indices[j], indices[i]]
    }
    const traps = new Set(indices.slice(0, huntCfg.trapsCount))
    const dogShield = Boolean(activePet && activePet.pet_id === 'dog' && activePet.hunger > 10)

    session = {
      mapId: mapInfo.id,
      traps,
      trapEmoji: huntCfg.trapEmoji,
      trapName: huntCfg.trapName,
      revealed: new Map(),
      revealedSafe: 0,
      dogShield,
      bag: { gold: 0, items: {} },
      expiresAt: Date.now() + DIG_TTL
    }
    activeTreasureHunts.set(player.jid, session)

    const hud = buildDigHud(client, session, getPlayerStats(player.jid))
    return sendPrivateButton(hud, m, client, [player.jid, m.sender], {
      publicIntro: `⛏️ @${player.jid.split('@')[0]} membuka galian *${huntCfg.title}* di *${mapInfo.emoji} ${mapInfo.name}*! _(Papan galian disembunyikan 🔒)_`,
      publicMentions: [player.jid]
    })
  }
}

function unlockedOrLabel(mapMeta) {
  return `${mapMeta.emoji} *${mapMeta.name}*`
}

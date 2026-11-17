// plugins/rpg/expedition.js

import { Button } from '../../lib/messageBuilder.js'
import { WORLD_MAPS, findWorldMap, formatGold } from '../../lib/rpg/catalog.js'
import {
  addGoldAndExp,
  addItemsBatch,
  updatePlayer,
  checkRpgCooldown,
  setRpgCooldown,
  upsertPet,
  advanceQuestProgress
} from '../../db/rpg.js'
import {
  activeDungeons,
  activeMapBosses,
  activeTreasureHunts,
  applyCommandFooter,
  canAccessMap,
  getMapLockDetails,
  ensurePlayer,
  formatDropList,
  formatLevelUpBanner,
  formatQuestNotice,
  formatSection,
  randomInt,
  sendActionNotice
} from '../../lib/rpg/combat.js'
import { renderWorldMapCard } from '../../lib/rpg/card.js'

const EXPEDITION_COOLDOWN = 60 * 1000 // Cooldown singkat 60 detik (tanpa menunggu durasi AFK)

const ACTION_QUICK_BUTTONS = {
  work: { label: '💼 Kerja Harian', id: '.kerja' },
  garden: { label: '🌾 Kebun Herbal', id: '.kebun' },
  chop: { label: '🪓 Nebang Kayu', id: '.nebang' },
  hunt: { label: '🏹 Berburu', id: '.berburu' },
  fish: { label: '🎣 Mancing', id: '.mancing' },
  mine: { label: '⛏️ Nambang', id: '.nambang' },
  dungeon: { label: '🏰 Dungeon', id: '.dungeon' },
  raid: { label: '🐲 World Boss Raid', id: '.raid' }
}

function getMapShortcutButtons(mapMeta, exclude = []) {
  const res = []
  for (const act of mapMeta.allowedActions || []) {
    if (exclude.includes(act)) continue
    const b = ACTION_QUICK_BUTTONS[act]
    if (b) res.push(b)
  }
  return res
}

function addMapTravelReplyButtons(btn, mapMeta) {
  btn.addReply('🧭 Ekspedisi Di Sini', '.ekspedisi', { icon: 'REVIEW' })
  for (const sc of getMapShortcutButtons(mapMeta).slice(0, 2)) {
    btn.addReply(sc.label, sc.id, { icon: 'REVIEW' })
  }
  btn.addReply('🗺️ Peta Dunia', '.map', { icon: 'REVIEW' })
}

export default {
  command: 'ekspedisi',
  alias: ['expedition', 'jelajah', 'map', 'peta', 'pindah', 'travel'],
  category: 'rpg',
  description: 'Peta Dunia RPG: Pindah Map Instan, Aksi Eksklusif Wilayah, & Ekspedisi Loot Berbeda',

  async execute(m, { client, args }) {
    const cmd = m.command
    const sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, client, { checkJail: true })
    if (!stats) return

    const { player, mapInfo, totalMaxHp, activePet } = stats
    const rawTargetQuery = ['pindah', 'travel', 'go', 'ke'].includes(sub)
      ? args.slice(1).join(' ').trim()
      : args.join(' ').trim()

    const matchedMap = rawTargetQuery ? findWorldMap(rawTargetQuery) : null
    const explicitTravel =
      ['pindah', 'travel'].includes(cmd) ||
      ['pindah', 'travel', 'go', 'ke'].includes(sub) ||
      (['map', 'peta'].includes(cmd) && Boolean(matchedMap)) ||
      (['ekspedisi', 'expedition', 'jelajah'].includes(cmd) && Boolean(matchedMap) && matchedMap.id !== mapInfo.id)

    // 1. PINDAH MAP INSTAN (.map pindah <nama> / .pindah <nama>)
    if (explicitTravel) {
      if (activeDungeons.has(player.jid) || activeDungeons.has(m.sender)) {
        return sendActionNotice(m, client, {
          title: '⚔️ Sedang di Dungeon',
          text: `Jangan kabur seenaknya lewat peta! Selesaikan pertarungan atau ketik *.kabur* dulu sebelum pindah map!`,
          cmd: '.serang',
          buttons: [
            { label: '⚔️ Serang Monster', id: '.serang' },
            { label: '🏃 Kabur Dungeon', id: '.kabur' }
          ]
        })
      }

      if (activeMapBosses.has(player.jid)) {
        return sendActionNotice(m, client, {
          title: '👹 Sedang Lawan Penjaga Map',
          text: 'Selesaikan duel melawan Penjaga Wilayah atau ketik *.penjaga kabur* dulu sebelum pindah map!',
          cmd: '.penjaga serang',
          buttons: [
            { label: '⚔️ Serang Penjaga', id: '.penjaga serang' },
            { label: '🏃 Kabur', id: '.penjaga kabur' }
          ]
        })
      }

      if (activeTreasureHunts.has(player.jid)) {
        return sendActionNotice(m, client, {
          title: '⛏️ Galian Harta Masih Aktif',
          text: 'Amankan loot galianmu (*Bawa Kabur*) dulu di *.gali ambil* sebelum pindah wilayah!',
          cmd: '.gali ambil',
          buttons: [
            { label: '🎒 Bawa Kabur Loot', id: '.gali ambil' },
            { label: '⛏️ Lanjut Gali', id: '.gali' }
          ]
        })
      }

      if (!matchedMap) {
        const btn = new Button(client)
          .setTitle('🗺️ Tujuan Map Tidak Ditemukan')
          .setBody(
            `Nama wilayahnya nggak dikenal tahu! Pilih salah satu map di daftar ini:\n\n` +
            Object.values(WORLD_MAPS).map((wm) => `> ◦ ${wm.emoji} *${wm.name}* (\`.pindah ${wm.id}\`)`).join('\n')
          )
          .addReply('🗺️ Buka Peta Dunia', '.map', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      if (matchedMap.id === mapInfo.id) {
        const btn = new Button(client)
          .setTitle(`${matchedMap.emoji} Sudah di ${matchedMap.name}`)
          .setBody(
            `B-Baka! Kamu kan memang lagi berdiri di *${matchedMap.emoji} ${matchedMap.name}* sekarang! Langsung aja ekspedisi atau pakai aksi wilayah ini! 😤\n\n` +
            `📌 *Aksi Aktif:* ${matchedMap.actionSummary}`
          )
        addMapTravelReplyButtons(btn, matchedMap)
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const lockInfo = getMapLockDetails(player, matchedMap)
      if (!lockInfo.unlocked) {
        const reqLines = []
        if (!lockInfo.levelOk) {
          const lvlStr = matchedMap.allowIfRebirth
            ? `Minimal *Level ${matchedMap.minLevel}* atau sudah *Rebirth (Tier 2)*`
            : `Minimal *Level ${matchedMap.minLevel}*`
          reqLines.push(`> ◦ 🎯 *Syarat Level:* ${lvlStr} _(Levelmu: Lv.${player.level})_`)
        }
        if (!lockInfo.bossOk && lockInfo.requiredBossMap) {
          const bossMeta = lockInfo.requiredBossMap.guardianBoss
          reqLines.push(
            `> ◦ 👹 *Syarat Penjaga:* Kalahkan *${bossMeta.emoji} ${bossMeta.name}* di *${lockInfo.requiredBossMap.emoji} ${lockInfo.requiredBossMap.name}*`
          )
        }

        const quickBtns = []
        if (!lockInfo.bossOk && lockInfo.requiredBossMap) {
          if (mapInfo.id === lockInfo.requiredBossMap.id) {
            quickBtns.push({ label: `👹 Lawan ${lockInfo.requiredBossMap.guardianBoss.name}`, id: '.penjaga' })
          } else {
            quickBtns.push({ label: `${lockInfo.requiredBossMap.emoji} Ke ${lockInfo.requiredBossMap.name}`, id: `.map pindah ${lockInfo.requiredBossMap.id}` })
          }
        }
        quickBtns.push({ label: '🗺️ Lihat Map Lain', id: '.map' })

        return sendActionNotice(m, client, {
          title: '🔒 Wilayah Belum Terbuka',
          text: `Kamu belum memenuhi syarat untuk masuk ke *${matchedMap.emoji} ${matchedMap.name}*!\n\n${reqLines.join('\n')}`,
          cmd: !lockInfo.bossOk ? '.penjaga' : '.map',
          buttons: quickBtns
        })
      }

      const cost = matchedMap.travelCost || 0
      if (player.gold < cost) {
        return sendActionNotice(m, client, {
          title: '💸 Ongkos Travel Kurang',
          text:
            `Uang di dompetmu belum cukup buat perjalanan ke *${matchedMap.emoji} ${matchedMap.name}*!\n\n` +
            `> ◦ 🪙 *Biaya:* ${formatGold(cost)}\n` +
            `> ◦ 👛 *Dompet:* ${formatGold(player.gold)}`,
          cmd: `.tarik ${cost}`,
          buttons: [
            { label: '🏦 Buka Bank ATM', id: '.bank' },
            { label: '🧭 Ekspedisi Di Sini', id: '.ekspedisi' },
            { label: '🗺️ Lihat Map', id: '.map' }
          ]
        })
      }

      const updated = updatePlayer(player.jid, {
        current_map: matchedMap.id,
        gold: player.gold - cost
      })

      const btn = new Button(client)
        .setTitle(`🧭 Tiba di ${matchedMap.emoji} ${matchedMap.name}`)
        .setBody(
          `Wushh! Kamu langsung tiba di *${matchedMap.emoji} ${matchedMap.name}*! 😤✨\n` +
          `_${matchedMap.desc}_\n\n` +
          formatSection('📋 *Info Wilayah Baru*', [
            `🪙 *Ongkos Travel:* ${cost > 0 ? `-${formatGold(cost)}` : 'Gratis'}`,
            `👛 *Sisa Dompet:* ${formatGold(updated.gold)}`,
            `⚡ *Aksi Tersedia:* ${matchedMap.actionSummary}`,
            `🎁 *Loot Ekspedisi:* ${matchedMap.expedition.lootSummary}`
          ])
        )
      addMapTravelReplyButtons(btn, matchedMap)
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 2. PETA DUNIA & INFO WILAYAH (.map / .peta)
    if (['map', 'peta'].includes(cmd)) {
      const mapBanner = await renderWorldMapCard(stats).catch(() => null)
      const mapSections = Object.values(WORLD_MAPS).map((wm) => {
        const isHere = wm.id === mapInfo.id
        const lock = getMapLockDetails(player, wm)
        let statusTag = '✅ Terbuka'
        if (isHere) {
          statusTag = '📍 Di Sini'
        } else if (!lock.unlocked) {
          if (!lock.levelOk) {
            statusTag = `🔒 Lv.${wm.minLevel}${wm.allowIfRebirth ? '/R1' : ''}`
          } else if (!lock.bossOk && lock.requiredBossMap) {
            statusTag = `🔒 Boss ${lock.requiredBossMap.name}`
          }
        }
        const costTag = wm.travelCost > 0 ? formatGold(wm.travelCost) : 'Gratis'

        return formatSection(`${wm.emoji} *${wm.name}* (${statusTag} • ${costTag})`, [
          `*Aksi:* ${wm.actionSummary}`,
          `*Loot:* ${wm.expedition.lootSummary}`
        ])
      })

      const btn = new Button(client)
        .setTitle('🗺️ Peta Dunia Adventurer')
        .setBody(
          `Posisi kamu sekarang ada di *${mapInfo.emoji} ${mapInfo.name}*!\n` +
          `Setiap wilayah punya *aksi berbeda*, *Galian Harta (.gali)*, *NPC Lokal (.npc)*, & *Penjaga Wilayah (.penjaga)*. 🌍✨\n\n` +
          `👤 *${player.name}* (Lv.${player.level}${player.rebirth > 0 ? ` • R${player.rebirth}` : ''}) • 👛 *${formatGold(player.gold)}*\n\n` +
          mapSections.join('\n\n')
        )

      if (mapBanner) {
        btn.setImage(mapBanner)
      }

      const sel = btn.addSelection('🗺️ Pindah Wilayah')
        .makeSection('🌍 Pilih Map Tujuan (Instan)', 'Travel')
      for (const wm of Object.values(WORLD_MAPS)) {
        if (wm.id === mapInfo.id) continue
        const lock = getMapLockDetails(player, wm)
        const costText = wm.travelCost > 0 ? formatGold(wm.travelCost) : 'Gratis'
        const rowTag = lock.unlocked
          ? 'Bisa Pindah'
          : !lock.levelOk
            ? `Min Lv.${wm.minLevel}`
            : `Boss ${lock.requiredBossMap?.guardianBoss?.name || 'Map'}`
        sel.makeRow(
          '',
          `${wm.emoji} ${wm.name}`,
          `${rowTag} • ${costText}`,
          `.map pindah ${wm.id}`
        )
      }

      btn.addReply('🧭 Ekspedisi Di Sini', '.ekspedisi', { icon: 'REVIEW' })
      btn.addReply('⛏️ Gali Harta 3x3', '.gali', { icon: 'REVIEW' })
      btn.addReply('🏪 NPC Wilayah', '.npc', { icon: 'REVIEW' })
      btn.addReply('👹 Penjaga Map', '.penjaga', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 3. EKSPEDISI WILAYAH SAAT INI (.ekspedisi / .jelajah — langsung & tanpa durasi tunggu!)
    const cd = checkRpgCooldown(player.jid, 'expedition', EXPEDITION_COOLDOWN)
    if (cd.onCooldown) {
      return sendActionNotice(m, client, {
        title: '⏳ Ekspedisi Cooldown',
        text:
          `Kamu baru aja selesai menyisir *${mapInfo.emoji} ${mapInfo.name}*! Istirahat dulu *${cd.remainingText}* sebelum ekspedisi lagi, atau langsung pindah map! 😤`,
        cmd: '.ekspedisi',
        buttons: [
          { label: '🧭 Coba Ekspedisi', id: '.ekspedisi' },
          { label: '🗺️ Pindah Map', id: '.map' },
          ...getMapShortcutButtons(mapInfo).slice(0, 1)
        ]
      })
    }

    const expCfg = mapInfo.expedition
    if (player.stamina < expCfg.staminaCost) {
      return sendActionNotice(m, client, {
        title: '⚡ Stamina Habis',
        text: `Butuh *${expCfg.staminaCost}⚡ Stamina* untuk ekspedisi di *${mapInfo.emoji} ${mapInfo.name}* (Sisa: *${player.stamina}/${player.max_stamina}*).`,
        cmd: '.heal energy_drink 1',
        buttons: [
          { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
          { label: '🧪 Menu Heal', id: '.heal' }
        ]
      })
    }

    if (player.hp <= 20) {
      return sendActionNotice(m, client, {
        title: '❤️ Darah Terlalu Tipis',
        text: `Darahmu tinggal *${player.hp}/${totalMaxHp} HP*! Sembuhkan dulu sebelum menjelajah *${mapInfo.name}*, baka! 😤`,
        cmd: '.heal potion 1',
        buttons: [
          { label: '🧪 Minum Potion', id: '.heal potion 1' },
          { label: '🏥 Menu Heal', id: '.heal' }
        ]
      })
    }

    setRpgCooldown(player.jid, 'expedition')

    // Hitung bonus Pet aktif
    const petActive = activePet && activePet.hunger > 10 ? activePet : null
    const foxLuck = petActive?.pet_id === 'fox' ? (0.15 + (petActive.level * 0.025)) : 0
    const dragonMult = petActive?.pet_id === 'dragon' ? (1.20 + (petActive.level * 0.02)) : 1.0
    const dogGuard = petActive?.pet_id === 'dog'

    // Roll Loot khas map saat ini
    const drops = {}
    for (const entry of expCfg.drops) {
      if (Math.random() < (entry.chance + foxLuck)) {
        const qty = randomInt(entry.qty[0], entry.qty[1])
        drops[entry.id] = (drops[entry.id] || 0) + qty
      }
    }
    // Jaminan minimal 1 item khas map supaya ekspedisi gak zonk total
    if (Object.keys(drops).length === 0 && expCfg.drops.length > 0) {
      const guaranteed = expCfg.drops[0]
      drops[guaranteed.id] = randomInt(guaranteed.qty[0], guaranteed.qty[1])
    }

    // Roll Event Acak di Map
    const ev = expCfg.events[randomInt(0, expCfg.events.length - 1)]
    let goldEarned = Math.round(randomInt(expCfg.gold[0], expCfg.gold[1]) * dragonMult)
    const expEarned = Math.round(randomInt(expCfg.exp[0], expCfg.exp[1]) * dragonMult)
    let eventNote = ev?.text || `Berhasil menyisir area ${mapInfo.name}.`
    let hpAfter = player.hp

    if (ev?.bonusGold) {
      goldEarned += ev.bonusGold
      eventNote += ` *(+${formatGold(ev.bonusGold)})*`
    }

    if (ev?.trapDmg) {
      if (dogGuard) {
        eventNote += ` ➔ *🐕 Anjing Penjaga melindungimu dari bahaya!*`
      } else {
        const dmg = randomInt(ev.trapDmg[0], ev.trapDmg[1])
        hpAfter = Math.max(1, player.hp - dmg)
        eventNote += ` *(-${dmg} HP)*`
      }
    }

    addItemsBatch(player.jid, drops)
    updatePlayer(player.jid, {
      hp: hpAfter,
      stamina: player.stamina - expCfg.staminaCost
    })

    if (activePet && activePet.hunger > 0) {
      upsertPet(player.jid, activePet.pet_id, activePet.level, activePet.exp + 8, Math.max(0, activePet.hunger - 2))
    }

    const res = addGoldAndExp(player.jid, goldEarned, expEarned)
    const completed = advanceQuestProgress(player.jid, 'expedition', 1)

    const petTag = petActive
      ? (petActive.pet_id === 'fox'
        ? ' *(+Bonus Loot Rubah 🦊)*'
        : petActive.pet_id === 'dragon'
          ? ' *(+Bonus Naga 🐉)*'
          : ' *(+Penjaga 🐕)*')
      : ''

    const btn = new Button(client)
      .setTitle(`${mapInfo.emoji} ${expCfg.title}`)
      .setBody(
        `Kamu menyelesaikan ekspedisi di *${mapInfo.emoji} ${mapInfo.name}*${petTag}!\n\n` +
        `🗺️ *Kejadian Perjalanan*\n> ◦ _${eventNote}_\n\n` +
        `📦 *Loot Eksklusif ${mapInfo.name}*\n${formatDropList(drops)}\n\n` +
        formatSection('📊 *Hasil & Kondisi*', [
          `🪙 *Gold:* +${formatGold(res.goldGain ?? goldEarned)}`,
          `✨ *EXP:* +${res.expGain ?? expEarned} EXP`,
          `❤️ *HP:* ${res.player.hp}/${totalMaxHp}`,
          `⚡ *Stamina:* ${res.player.stamina}/${res.player.max_stamina} (-${expCfg.staminaCost})`
        ]) +
        formatLevelUpBanner(res) +
        formatQuestNotice(completed)
      )

    btn.addReply('🧭 Ekspedisi Lagi', '.ekspedisi', { icon: 'REVIEW' })
    for (const sc of getMapShortcutButtons(mapInfo).slice(0, 1)) {
      btn.addReply(sc.label, sc.id, { icon: 'REVIEW' })
    }
    btn.addReply('🗺️ Pindah Map', '.map', { icon: 'REVIEW' })
    btn.addReply('🎒 Isi Tas', '.inv', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

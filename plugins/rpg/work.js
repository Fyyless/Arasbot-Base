// plugins/rpg/work.js

import { Button } from '../../lib/messageBuilder.js'
import {
  TOOL_TIERS,
  JOBS_FLAVOR,
  formatGold
} from '../../lib/rpg/catalog.js'
import {
  addGoldAndExp,
  addItem,
  addItemsBatch,
  getItemCount,
  updatePlayer,
  useToolDurability,
  checkRpgCooldown,
  setRpgCooldown,
  upsertPet,
  advanceQuestProgress
} from '../../db/rpg.js'
import {
  applyCommandFooter,
  ensureMapAction,
  ensurePlayer,
  randomInt,
  formatDropList,
  formatSection,
  formatLevelUpBanner,
  formatQuestNotice,
  sendActionNotice
} from '../../lib/rpg/combat.js'

const COOLDOWNS = {
  mine: 45 * 1000,
  fish: 40 * 1000,
  hunt: 45 * 1000,
  chop: 40 * 1000,
  work: 120 * 1000,
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000
}

function getGatherMultipliers(stats, toolObj) {
  const tierMeta = TOOL_TIERS[toolObj?.tier || 1] || TOOL_TIERS[1]
  const enhanceMult = 1 + ((toolObj?.level || 0) * 0.08)
  const archerMult = stats.player.role === 'archer' ? 1.3 : 1.0

  let foxLuck = 0
  if (stats.activePet && stats.activePet.pet_id === 'fox' && stats.activePet.hunger > 10) {
    foxLuck = 0.20 + (stats.activePet.level * 0.03)
  }

  return {
    qtyMult: tierMeta.gatherBonus * enhanceMult * archerMult,
    foxLuck,
    tier: toolObj?.tier || 1
  }
}

function reduceActivePetHunger(stats) {
  if (stats.activePet && stats.activePet.hunger > 0) {
    const p = stats.activePet
    upsertPet(stats.player.jid, p.pet_id, p.level, p.exp + 5, Math.max(0, p.hunger - 2))
  }
}

export default {
  command: 'nambang',
  alias: [
    'mine', 'mining',
    'mancing', 'fish', 'fishing',
    'berburu', 'hunt', 'hunting',
    'nebang', 'chop',
    'kerja', 'work',
    'daily', 'klaim', 'weekly'
  ],
  category: 'rpg',
  description: 'Grinding harian: Nambang, Mancing, Berburu, Nebang, Kerja, & Klaim Daily/Weekly',

  async execute(m, { client }) {
    const cmd = m.command
    const stats = await ensurePlayer(m, client, { checkJail: true })
    if (!stats) return

    const { player, tools, totalMaxHp } = stats

    // 1. DAILY & WEEKLY CLAIM (.daily / .klaim / .weekly)
    if (['daily', 'klaim', 'weekly'].includes(cmd)) {
      const isWeekly = cmd === 'weekly'
      const actionKey = isWeekly ? 'weekly' : 'daily'
      const cd = checkRpgCooldown(m.sender, actionKey, COOLDOWNS[actionKey])

      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
          title: '⏳ Suplai Belum Siap',
          text:
            `I-ih rakus banget sih! Kamu kan udah ambil jatah *${isWeekly ? 'Mingguan' : 'Harian'}*, baka! 😤💢\n\n` +
            `> ◦ ⏱️ *Sisa Waktu:* ${cd.remainingText}`,
          cmd: isWeekly ? '.weekly' : '.daily',
          buttons: [
            { label: '⛏️ Nambang', id: '.nambang' },
            { label: '🏰 Dungeon', id: '.dungeon' }
          ]
        })
      }

      setRpgCooldown(m.sender, actionKey)

      if (isWeekly) {
        const goldReward = 6000 + (player.level * 850)
        const expReward = 500 + (player.level * 120)
        const items = {
          rare_crate: 2,
          mythic_crate: 1,
          mega_potion: 3,
          energy_drink: 4
        }
        addItemsBatch(m.sender, items)
        const res = addGoldAndExp(m.sender, goldReward, expReward)

        const btn = new Button(client)
          .setTitle('🎁 Klaim Suplai Mingguan')
          .setBody(
            `Hmph! Nih jatah mingguan dari Guild buat kamu! Habisin dengan bijak ya, jangan boros! 😤✨\n\n` +
            formatSection('💰 *Hadiah Utama*', [
              `🪙 *Gold:* +${formatGold(goldReward)}`,
              `✨ *EXP:* +${expReward} EXP`
            ]) +
            `\n\n🎁 *Item Suplai*\n${formatDropList(items)}` +
            formatLevelUpBanner(res)
          )
          .addReply('📦 Buka Crate', '.open', { icon: 'REVIEW' })
          .addReply('🏦 Simpan Gold', '.nabung all', { icon: 'REVIEW' })
          .addReply('🎒 Isi Tas', '.inv', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      const goldReward = 1200 + (player.level * 250)
      const expReward = 140 + (player.level * 35)
      const items = {
        potion: 3,
        energy_drink: 2,
        bait: 12,
        common_crate: 1
      }
      addItemsBatch(m.sender, items)
      updatePlayer(m.sender, { hp: totalMaxHp, stamina: player.max_stamina })
      const res = addGoldAndExp(m.sender, goldReward, expReward)

      const btn = new Button(client)
        .setTitle('🎁 Klaim Suplai Harian')
        .setBody(
          `Hmph! Nih jatah harianmu udah aku siapin, sekalian aku pulihin HP & Stamina biar nggak pingsan di jalan, baka! 😤✨\n\n` +
          formatSection('💰 *Hadiah Utama*', [
            `🪙 *Gold:* +${formatGold(goldReward)}`,
            `✨ *EXP:* +${expReward} EXP`,
            `❤️ *Vitalitas:* HP & Stamina Penuh (100%)`
          ]) +
          `\n\n🎒 *Item Suplai*\n${formatDropList(items)}` +
          formatLevelUpBanner(res)
        )
        .addReply('📦 Buka Crate', '.open common 1', { icon: 'REVIEW' })
        .addReply('🏦 Simpan ke Bank', '.nabung all', { icon: 'REVIEW' })
        .addReply('⛏️ Nambang', '.nambang', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 2. KERJA HARIAN GUILD (.kerja / .work)
    if (['kerja', 'work'].includes(cmd)) {
      if (!await ensureMapAction(m, client, stats, 'work')) return
      const cd = checkRpgCooldown(m.sender, 'work', COOLDOWNS.work)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
          title: '⏳ Kerja Cooldown',
          text: `Istirahat dulu sebentar! Tunggu *${cd.remainingText}* lagi baru ambil kerjaan baru, baka! 😤`,
          cmd: '.kerja',
          buttons: [
            { label: '🔄 Coba Kerja Lagi', id: '.kerja' },
            { label: '⛏️ Nambang', id: '.nambang' },
            { label: '🎣 Mancing', id: '.mancing' }
          ]
        })
      }

      const STAM_COST = 10
      if (player.stamina < STAM_COST) {
        return sendActionNotice(m, client, {
          title: '⚡ Stamina Habis',
          text: `Stamina kamu kurang (*${player.stamina}/${player.max_stamina}*) buat kerja! Pulihkan dulu pakai Potion/Elixir.`,
          cmd: '.heal energy_drink 1',
          buttons: [
            { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
            { label: '🧪 Menu Heal', id: '.heal' }
          ]
        })
      }

      setRpgCooldown(m.sender, 'work')
      const job = JOBS_FLAVOR[randomInt(0, JOBS_FLAVOR.length - 1)]
      const baseGold = randomInt(job.min, job.max) + (player.level * 45)
      const expGain = randomInt(45, 85) + (player.level * 10)

      updatePlayer(m.sender, { stamina: player.stamina - STAM_COST })
      const res = addGoldAndExp(m.sender, baseGold, expGain)

      const btn = new Button(client)
        .setTitle('💼 Pekerjaan Selesai')
        .setBody(
          `_${job.text}._\n\n` +
          formatSection('🎁 *Hasil Kerja*', [
            `📍 *Wilayah:* ${stats.mapInfo.emoji} ${stats.mapInfo.name}`,
            `🪙 *Upah:* +${formatGold(baseGold)}`,
            `✨ *EXP:* +${expGain} EXP`,
            `⚡ *Stamina:* ${res.player.stamina}/${res.player.max_stamina} (-${STAM_COST})`
          ]) +
          formatLevelUpBanner(res)
        )
        .addReply('🏦 Simpan ke Bank', '.nabung all', { icon: 'REVIEW' })
        .addReply('⛏️ Nambang', '.nambang', { icon: 'REVIEW' })
        .addReply('🎣 Mancing', '.mancing', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 3. MENAMBANG / MINING (.nambang / .mine)
    if (['nambang', 'mine', 'mining'].includes(cmd)) {
      if (!await ensureMapAction(m, client, stats, 'mine')) return
      const cd = checkRpgCooldown(m.sender, 'mine', COOLDOWNS.mine)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
          title: '⏳ Tambang Cooldown',
          text: `Tambangnya masih berasap! Tunggu *${cd.remainingText}* lagi ya, jangan buru-buru! 😤`,
          cmd: '.nambang',
          buttons: [
            { label: '⛏️ Coba Nambang Lagi', id: '.nambang' },
            { label: '🎣 Mancing', id: '.mancing' },
            { label: '🏰 Dungeon', id: '.dungeon' }
          ]
        })
      }

      const pickaxe = tools.pickaxe
      if (pickaxe.durability <= 0) {
        return sendActionNotice(m, client, {
          title: '💥 Pickaxe Rusak',
          text: `Pickaxe kamu udah rusak (*0/${pickaxe.max_dur}*)! Perbaiki dulu sebelum nambang lagi!`,
          cmd: '.repair pickaxe',
          buttons: [
            { label: '🔧 Repair Pickaxe', id: '.repair pickaxe' },
            { label: '🔧 Repair Semua', id: '.repair all' }
          ]
        })
      }

      const STAM_COST = 12
      if (player.stamina < STAM_COST) {
        return sendActionNotice(m, client, {
          title: '⚡ Stamina Habis',
          text: `Stamina kamu habis (*${player.stamina}/${player.max_stamina}*)! Pulihkan dulu pakai Energy Elixir atau Steak.`,
          cmd: '.heal energy_drink 1',
          buttons: [
            { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
            { label: '🧪 Menu Heal', id: '.heal' }
          ]
        })
      }

      setRpgCooldown(m.sender, 'mine')
      const { qtyMult: baseQtyMult, foxLuck, tier } = getGatherMultipliers(stats, pickaxe)
      const mapId = stats.mapInfo.id
      const isDragonPeak = mapId === 'puncak_naga'
      const isCrystalCave = mapId === 'gua_kristal'
      const qtyMult = baseQtyMult * (isDragonPeak ? 1.35 : isCrystalCave ? 1.2 : 1.0)

      const drops = {
        stone: Math.max(1, Math.round(randomInt(2, 5) * qtyMult)),
        coal: Math.max(1, Math.round(randomInt(1, 3) * qtyMult))
      }

      if (Math.random() < 0.78 + foxLuck) {
        drops.iron = Math.max(1, Math.round(randomInt(1, 3) * qtyMult))
      }
      if ((tier >= 2 || isCrystalCave || isDragonPeak) && Math.random() < (isCrystalCave ? 0.58 : 0.45) + foxLuck) {
        drops.gold_ore = Math.max(1, Math.round(randomInt(1, 2) * (qtyMult * 0.75)))
      }
      if ((tier >= 3 || isDragonPeak || isCrystalCave) && Math.random() < (isDragonPeak ? 0.42 : isCrystalCave ? 0.34 : 0.25) + foxLuck) {
        drops.diamond = Math.max(1, Math.round(randomInt(1, 2) * (qtyMult * 0.55)))
      }
      if ((tier >= 4 || isDragonPeak) && Math.random() < (isDragonPeak ? 0.28 : 0.14) + foxLuck) {
        drops.mythril = isDragonPeak && tier >= 4 ? randomInt(1, 2) : 1
      }
      if (Math.random() < (isCrystalCave ? 0.16 : 0.12) + (foxLuck * 0.5)) {
        drops[isCrystalCave || isDragonPeak ? 'rare_crate' : 'common_crate'] = 1
      }

      addItemsBatch(m.sender, drops)
      const updatedTool = useToolDurability(m.sender, 'pickaxe', 2)
      updatePlayer(m.sender, { stamina: player.stamina - STAM_COST })
      reduceActivePetHunger(stats)

      const mapBonusMult = isDragonPeak ? 1.35 : isCrystalCave ? 1.15 : 1.0
      const goldBonus = Math.round(randomInt(40, 110) * tier * mapBonusMult)
      const expGain = Math.round((randomInt(35, 70) + (tier * 15)) * mapBonusMult)
      const res = addGoldAndExp(m.sender, goldBonus, expGain)
      const completed = advanceQuestProgress(m.sender, 'mine', 1)

      const btn = new Button(client)
        .setTitle('⛏️ Hasil Menambang')
        .setBody(
          `Lumayan juga hasil tambangmu di *${stats.mapInfo.emoji} ${stats.mapInfo.name}*! Jangan lupa dijual atau buat upgrade alat ya! 😤✨\n\n` +
          `📦 *Material Diperoleh*\n${formatDropList(drops)}\n\n` +
          formatSection('📊 *Bonus & Kondisi*', [
            `📍 *Wilayah:* ${stats.mapInfo.emoji} ${stats.mapInfo.name}`,
            `🪙 *Koin:* +${formatGold(res.goldGain ?? goldBonus)}`,
            `✨ *EXP:* +${res.expGain ?? expGain} EXP`,
            `⚡ *Stamina:* ${res.player.stamina}/${res.player.max_stamina}`,
            `🔧 *Pickaxe ${TOOL_TIERS[tier].name}:* ${updatedTool.durability}/${updatedTool.max_dur}`
          ]) +
          formatLevelUpBanner(res) +
          formatQuestNotice(completed)
        )
        .addReply('⛏️ Nambang Lagi', '.nambang', { icon: 'REVIEW' })
        .addReply('💰 Jual Tambang', '.sell all ore', { icon: 'REVIEW' })
        .addReply('🔧 Repair Pickaxe', '.repair pickaxe', { icon: 'REVIEW' })
        .addReply('🧪 Heal', '.heal', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 4. MEMANCING / FISHING (.mancing / .fish)
    if (['mancing', 'fish', 'fishing'].includes(cmd)) {
      if (!await ensureMapAction(m, client, stats, 'fish')) return
      const cd = checkRpgCooldown(m.sender, 'fish', COOLDOWNS.fish)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
          title: '⏳ Mancing Cooldown',
          text: `Ikannya masih pada kabur! Tunggu *${cd.remainingText}* lagi ya! 😤`,
          cmd: '.mancing',
          buttons: [
            { label: '🎣 Coba Mancing Lagi', id: '.mancing' },
            { label: '🏹 Berburu', id: '.berburu' },
            { label: '⛏️ Nambang', id: '.nambang' }
          ]
        })
      }

      const rod = tools.fishingrod
      if (rod.durability <= 0) {
        return sendActionNotice(m, client, {
          title: '💥 Fishing Rod Rusak',
          text: `Fishing Rod kamu rusak (*0/${rod.max_dur}*)! Perbaiki dulu sebelum melempar kail!`,
          cmd: '.repair fishingrod',
          buttons: [
            { label: '🔧 Repair Rod', id: '.repair fishingrod' },
            { label: '🔧 Repair Semua', id: '.repair all' }
          ]
        })
      }

      const baitOwned = getItemCount(m.sender, 'bait')
      if (baitOwned <= 0) {
        const btn = new Button(client)
          .setTitle('🪱 Umpan Habis')
          .setBody(`B-Baka! Gimana mau mancing kalau umpannya kosong?! Beli *Umpan Pancing* dulu di toko sana! 😤💢`)
          .addReply('🪱 Beli 10 Umpan', '.buy bait 10', { icon: 'REVIEW' })
          .addReply('🪱 Beli 30 Umpan', '.buy bait 30', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const STAM_COST = 10
      if (player.stamina < STAM_COST) {
        return sendActionNotice(m, client, {
          title: '⚡ Stamina Habis',
          text: `Stamina kamu habis (*${player.stamina}/${player.max_stamina}*)! Pulihkan dulu pakai *.heal*.`,
          cmd: '.heal energy_drink 1',
          buttons: [
            { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
            { label: '🧪 Menu Heal', id: '.heal' }
          ]
        })
      }

      setRpgCooldown(m.sender, 'fish')
      addItem(m.sender, 'bait', -1)

      const { qtyMult: baseQtyMult, foxLuck, tier } = getGatherMultipliers(stats, rod)
      const isOcean = stats.mapInfo.id === 'samudra_badai'
      const qtyMult = baseQtyMult * (isOcean ? 1.35 : 1.0)
      const drops = {
        ikan_kecil: Math.max(1, Math.round(randomInt(2, 4) * qtyMult)),
        ikan_nila: Math.max(1, Math.round(randomInt(1, 3) * qtyMult))
      }

      if (Math.random() < (isOcean ? 0.72 : 0.55) + foxLuck) {
        drops.kepiting = Math.max(1, Math.round(randomInt(1, 2) * (qtyMult * 0.8)))
      }
      if ((tier >= 2 || isOcean) && Math.random() < (isOcean ? 0.62 : 0.28) + foxLuck) {
        drops.ikan_buntal = Math.max(1, Math.round(randomInt(1, 2) * (qtyMult * 0.65)))
      }
      if ((isOcean ? tier >= 2 : tier >= 3) && Math.random() < (isOcean ? 0.38 : 0.16) + foxLuck) {
        drops.ikan_hiu = 1
      }
      if ((isOcean ? tier >= 3 : tier >= 4) && Math.random() < (isOcean ? 0.18 : 0.06) + foxLuck) {
        drops.paus_emas = 1
      }
      if (Math.random() < (isOcean ? 0.22 : 0.14) + (foxLuck * 0.5)) {
        drops[isOcean ? 'rare_crate' : 'common_crate'] = 1
      }

      addItemsBatch(m.sender, drops)
      const updatedTool = useToolDurability(m.sender, 'fishingrod', 2)
      updatePlayer(m.sender, { stamina: player.stamina - STAM_COST })
      reduceActivePetHunger(stats)

      const goldOceanBonus = isOcean ? randomInt(90, 220) : 0
      const expGain = Math.round((randomInt(30, 65) + (tier * 12)) * (isOcean ? 1.3 : 1.0))
      const res = addGoldAndExp(m.sender, goldOceanBonus, expGain)
      const completed = advanceQuestProgress(m.sender, 'fish', 1)

      const btn = new Button(client)
        .setTitle('🎣 Hasil Memancing')
        .setBody(
          `Wih, dapet tangkapan lumayan di *${stats.mapInfo.emoji} ${stats.mapInfo.name}*! Jangan lupa sisain buat makan ya! 😤🐟\n\n` +
          `🐟 *Tangkapan Ikan*\n${formatDropList(drops)}\n\n` +
          formatSection('📊 *Status & Alat*', [
            `📍 *Wilayah:* ${stats.mapInfo.emoji} ${stats.mapInfo.name}`,
            goldOceanBonus > 0 ? `🪙 *Bonus Laut:* +${formatGold(res.goldGain ?? goldOceanBonus)}` : null,
            `✨ *EXP:* +${res.expGain ?? expGain} EXP`,
            `🪱 *Sisa Umpan:* ${baitOwned - 1}x`,
            `⚡ *Stamina:* ${res.player.stamina}/${res.player.max_stamina}`,
            `🔧 *Rod ${TOOL_TIERS[tier].name}:* ${updatedTool.durability}/${updatedTool.max_dur}`
          ]) +
          formatLevelUpBanner(res) +
          formatQuestNotice(completed)
        )
        .addReply('🎣 Mancing Lagi', '.mancing', { icon: 'REVIEW' })
        .addReply('💰 Jual Ikan', '.sell all fish', { icon: 'REVIEW' })
        .addReply('🪱 Beli Umpan', '.buy bait 15', { icon: 'REVIEW' })
        .addReply('🔧 Repair Rod', '.repair fishingrod', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 5. BERBURU DI HUTAN (.berburu / .hunt)
    if (['berburu', 'hunt', 'hunting'].includes(cmd)) {
      if (!await ensureMapAction(m, client, stats, 'hunt')) return
      const cd = checkRpgCooldown(m.sender, 'hunt', COOLDOWNS.hunt)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
          title: '⏳ Berburu Cooldown',
          text: `Hewan buruan lagi sembunyi! Tunggu *${cd.remainingText}* lagi ya! 😤`,
          cmd: '.berburu',
          buttons: [
            { label: '🏹 Coba Berburu Lagi', id: '.berburu' },
            { label: '🪓 Nebang', id: '.nebang' },
            { label: '⛏️ Nambang', id: '.nambang' }
          ]
        })
      }

      const weapon = tools.weapon
      if (weapon.durability <= 0) {
        return sendActionNotice(m, client, {
          title: '💥 Senjata Rusak',
          text: `Senjata kamu rusak (*0/${weapon.max_dur}*)! Perbaiki dulu sebelum masuk hutan!`,
          cmd: '.repair weapon',
          buttons: [
            { label: '🔧 Repair Senjata', id: '.repair weapon' },
            { label: '🔧 Repair Semua', id: '.repair all' }
          ]
        })
      }

      if (player.hp <= 20) {
        return sendActionNotice(m, client, {
          title: '❤️ Darah Terlalu Rendah',
          text: `Darahmu tinggal *${player.hp} HP*! Jangan nekat masuk hutan, heal dulu sana! 😤`,
          cmd: '.heal',
          buttons: [
            { label: '🧪 Minum Potion', id: '.heal potion 1' },
            { label: '🏥 Menu Heal', id: '.heal' }
          ]
        })
      }

      const STAM_COST = 14
      if (player.stamina < STAM_COST) {
        return sendActionNotice(m, client, {
          title: '⚡ Stamina Habis',
          text: `Stamina kamu habis (*${player.stamina}/${player.max_stamina}*)! Pulihkan dulu pakai *.heal*.`,
          cmd: '.heal energy_drink 1',
          buttons: [
            { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
            { label: '🧪 Menu Heal', id: '.heal' }
          ]
        })
      }

      setRpgCooldown(m.sender, 'hunt')
      const { qtyMult: baseQtyMult, foxLuck, tier } = getGatherMultipliers(stats, weapon)
      const mapId = stats.mapInfo.id
      const isDragonPeak = mapId === 'puncak_naga'
      const isOcean = mapId === 'samudra_badai'
      const qtyMult = baseQtyMult * (isDragonPeak ? 1.35 : isOcean ? 1.2 : 1.0)

      const drops = {
        daging: Math.max(1, Math.round(randomInt(2, 4) * qtyMult)),
        kulit: Math.max(1, Math.round(randomInt(1, 3) * qtyMult))
      }

      if (Math.random() < (isDragonPeak ? 0.72 : 0.55) + foxLuck) {
        drops.taring = Math.max(1, Math.round(randomInt(1, 2) * (qtyMult * 0.7)))
      }
      if ((tier >= 2 || isDragonPeak) && Math.random() < (isDragonPeak ? 0.48 : 0.30) + foxLuck) {
        drops.cakar_harimau = isDragonPeak ? randomInt(1, 2) : 1
      }
      if ((isDragonPeak ? tier >= 2 : tier >= 4) && Math.random() < (isDragonPeak ? 0.35 : 0.15) + foxLuck) {
        drops.sisik_naga = 1
      }
      if (mapId === 'hutan_kabut' && Math.random() < 0.30 + foxLuck) {
        drops.red_herb = randomInt(1, 2)
      }
      if (isOcean) {
        if (Math.random() < 0.58 + foxLuck) drops.kepiting = randomInt(1, 3)
        if (Math.random() < 0.20 + foxLuck) drops.ikan_hiu = 1
        if (Math.random() < 0.14 + (foxLuck * 0.5)) drops.rare_crate = 1
      }

      const beastScratch = randomInt(isDragonPeak ? 10 : 5, isDragonPeak ? 22 : 14)
      const newHp = Math.max(1, player.hp - beastScratch)

      addItemsBatch(m.sender, drops)
      const updatedTool = useToolDurability(m.sender, 'weapon', 2)
      updatePlayer(m.sender, { hp: newHp, stamina: player.stamina - STAM_COST })
      reduceActivePetHunger(stats)

      const mapHuntMult = isDragonPeak ? 1.45 : isOcean ? 1.25 : 1.0
      const goldBonus = Math.round(randomInt(55, 130) * tier * mapHuntMult)
      const expGain = Math.round((randomInt(45, 85) + (tier * 18)) * mapHuntMult)
      const res = addGoldAndExp(m.sender, goldBonus, expGain)
      const completed = advanceQuestProgress(m.sender, 'hunt', 1)

      const btn = new Button(client)
        .setTitle('🏹 Hasil Berburu')
        .setBody(
          `Kamu berhasil menaklukkan buruan di *${stats.mapInfo.emoji} ${stats.mapInfo.name}*! Hati-hati luka cakarannya ya! 😤🏹\n\n` +
          `🍖 *Hasil Buruan*\n${formatDropList(drops)}\n\n` +
          formatSection('📊 *Bonus & Kondisi*', [
            `📍 *Wilayah:* ${stats.mapInfo.emoji} ${stats.mapInfo.name}`,
            `🪙 *Bounty:* +${formatGold(res.goldGain ?? goldBonus)}`,
            `✨ *EXP:* +${res.expGain ?? expGain} EXP`,
            `❤️ *HP:* ${res.player.hp}/${totalMaxHp} (-${beastScratch})`,
            `⚡ *Stamina:* ${res.player.stamina}/${res.player.max_stamina}`,
            `⚔️ *Senjata ${TOOL_TIERS[tier].name}:* ${updatedTool.durability}/${updatedTool.max_dur}`
          ]) +
          formatLevelUpBanner(res) +
          formatQuestNotice(completed)
        )
        .addReply('🏹 Berburu Lagi', '.berburu', { icon: 'REVIEW' })
        .addReply('🥩 Masak Steak', '.craft steak', { icon: 'REVIEW' })
        .addReply('💰 Jual Buruan', '.sell all hunt', { icon: 'REVIEW' })
        .addReply('🧪 Heal', '.heal', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 6. MENEBANG POHON (.nebang / .chop)
    if (['nebang', 'chop'].includes(cmd)) {
      if (!await ensureMapAction(m, client, stats, 'chop')) return
      const cd = checkRpgCooldown(m.sender, 'chop', COOLDOWNS.chop)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
          title: '⏳ Nebang Cooldown',
          text: `Pohonnya belum tumbuh lagi! Tunggu *${cd.remainingText}* lagi ya! 😤`,
          cmd: '.nebang',
          buttons: [
            { label: '🪓 Coba Nebang Lagi', id: '.nebang' },
            { label: '⛏️ Nambang', id: '.nambang' },
            { label: '🎣 Mancing', id: '.mancing' }
          ]
        })
      }

      const axe = tools.axe
      if (axe.durability <= 0) {
        return sendActionNotice(m, client, {
          title: '💥 Axe Rusak',
          text: `Axe kamu rusak (*0/${axe.max_dur}*)! Perbaiki dulu sebelum nebang lagi!`,
          cmd: '.repair axe',
          buttons: [
            { label: '🔧 Repair Axe', id: '.repair axe' },
            { label: '🔧 Repair Semua', id: '.repair all' }
          ]
        })
      }

      const STAM_COST = 10
      if (player.stamina < STAM_COST) {
        return sendActionNotice(m, client, {
          title: '⚡ Stamina Habis',
          text: `Stamina kamu habis (*${player.stamina}/${player.max_stamina}*)! Pulihkan dulu pakai *.heal*.`,
          cmd: '.heal energy_drink 1',
          buttons: [
            { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
            { label: '🧪 Menu Heal', id: '.heal' }
          ]
        })
      }

      setRpgCooldown(m.sender, 'chop')
      const { qtyMult: baseQtyMult, foxLuck, tier } = getGatherMultipliers(stats, axe)
      const qtyMult = baseQtyMult * 1.2

      const drops = {
        wood: Math.max(2, Math.round(randomInt(3, 6) * qtyMult))
      }

      if (Math.random() < 0.62 + foxLuck) {
        drops.oak_wood = Math.max(1, Math.round(randomInt(1, 3) * (qtyMult * 0.8)))
      }
      if (tier >= 3 && Math.random() < 0.30 + foxLuck) {
        drops.magic_wood = Math.max(1, Math.round(randomInt(1, 2) * (qtyMult * 0.55)))
      }
      if (Math.random() < 0.22 + (foxLuck * 0.5)) {
        drops.herb_seed = 1
      }

      addItemsBatch(m.sender, drops)
      const updatedTool = useToolDurability(m.sender, 'axe', 2)
      updatePlayer(m.sender, { stamina: player.stamina - STAM_COST })
      reduceActivePetHunger(stats)

      const expGain = randomInt(30, 60) + (tier * 10)
      const res = addGoldAndExp(m.sender, 0, expGain)
      const completed = advanceQuestProgress(m.sender, 'chop', 1)

      const btn = new Button(client)
        .setTitle('🪓 Hasil Menebang')
        .setBody(
          `Hmph, lumayan buat stok kayu upgrade alat dari *${stats.mapInfo.emoji} ${stats.mapInfo.name}*! 😤🪵\n\n` +
          `🪵 *Kayu Diperoleh*\n${formatDropList(drops)}\n\n` +
          formatSection('📊 *Status & Alat*', [
            `📍 *Wilayah:* ${stats.mapInfo.emoji} ${stats.mapInfo.name}`,
            `✨ *EXP:* +${res.expGain ?? expGain} EXP`,
            `⚡ *Stamina:* ${res.player.stamina}/${res.player.max_stamina}`,
            `🔧 *Axe ${TOOL_TIERS[tier].name}:* ${updatedTool.durability}/${updatedTool.max_dur}`
          ]) +
          formatLevelUpBanner(res) +
          formatQuestNotice(completed)
        )
        .addReply('🪓 Nebang Lagi', '.nebang', { icon: 'REVIEW' })
        .addReply('💰 Jual Kayu', '.sell all wood', { icon: 'REVIEW' })
        .addReply('🔧 Repair Axe', '.repair axe', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }
  }
}

// plugins/rpg/garden.js

import { Button } from '../../lib/messageBuilder.js'
import { ITEMS, SEEDS, GARDEN_EXPANSIONS, formatGold } from '../../lib/rpg/catalog.js'
import {
  getItemCount,
  addItem,
  addItemsBatch,
  updatePlayer,
  getGardenPlots,
  plantGardenPlot,
  removeGardenPlot,
  formatRemainingTime,
  advanceQuestProgress
} from '../../db/rpg.js'
import {
  applyCommandFooter,
  ensureMapAction,
  ensurePlayer,
  randomInt,
  formatSection,
  formatDropList,
  formatQuestNotice
} from '../../lib/rpg/combat.js'

function resolveSeedKey(raw) {
  if (!raw) return null
  const q = String(raw).toLowerCase().trim()
  if (SEEDS[q]) return q
  if (q.includes('herb') || q.includes('daun')) return 'herb_seed'
  if (q.includes('berry') || q.includes('mana')) return 'berry_seed'
  if (q.includes('spore') || q.includes('jamur')) return 'spore_seed'
  if (q.includes('lotus') || q.includes('naga') || q.includes('bunga')) return 'lotus_seed'
  return null
}

export default {
  command: 'kebun',
  alias: ['garden', 'tanam', 'panen', 'farm', 'alkimia'],
  category: 'rpg',
  description: 'Kebun Herbal & Alkimia Pasif: Tanam bibit, panen tanaman, & racik ramuan langka',

  async execute(m, { client, args }) {
    const cmd = m.command
    const sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, client, { checkJail: true })
    if (!stats) return
    if (!await ensureMapAction(m, client, stats, 'garden')) return

    const { player, activePet } = stats
    const totalSlots = Math.max(2, Math.min(5, player.garden_slots || 2))
    const now = Date.now()

    // 1. EXPAND PETAK KEBUN (.kebun expand)
    if (sub === 'expand' || sub === 'upgrade') {
      const nextSlot = totalSlots + 1
      const cost = GARDEN_EXPANSIONS[nextSlot]
      if (!cost) {
        return m.reply(`Kebun kamu udah maksimal (*5/5 Petak*) tahu! Jangan serakah deh! 😤🌾`)
      }
      if (player.gold < cost) {
        return m.reply(`Dompetmu kurang buat buka Petak ke-${nextSlot}! Butuh *${formatGold(cost)}*, dompetmu *${formatGold(player.gold)}*.`)
      }

      updatePlayer(player.jid, {
        gold: player.gold - cost,
        garden_slots: nextSlot
      })

      const btn = new Button(client)
        .setTitle('📐 Petak Kebun Diperluas')
        .setBody(
          `Selamat! Lahan kebun *${player.name}* sekarang bertambah jadi *${nextSlot} Petak*! 🌱✨\n` +
          `Biaya pembukaan lahan: -${formatGold(cost)}`
        )
        .addReply('🌾 Buka Kebun', '.kebun', { icon: 'REVIEW' })
        .addReply('🌱 Tanam Herb', '.tanam herb', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 2. PANEN TANAMAN (.panen / .kebun panen)
    if (cmd === 'panen' || ['panen', 'harvest'].includes(sub)) {
      const plots = getGardenPlots(player.jid)
      const readyPlots = plots.filter((p) => now >= p.ready_at)

      if (readyPlots.length === 0) {
        if (plots.length === 0) {
          return m.reply('Kebunmu masih kosong melompong tahu! Tanam bibit dulu pakai *.tanam herb*! 🌱')
        }
        const soonest = Math.min(...plots.map((p) => p.ready_at - now))
        return m.reply(`Belum ada tanaman yang siap dipanen! Petak terdekat siap dalam *${formatRemainingTime(soonest)}* lagi! ⏳🌿`)
      }

      const foxActive = activePet && activePet.pet_id === 'fox' && activePet.hunger > 10
      const harvested = {}

      for (const plot of readyPlots) {
        const seedMeta = SEEDS[plot.seed_id]
        if (seedMeta) {
          let qty = randomInt(seedMeta.qty[0], seedMeta.qty[1])
          if (foxActive && Math.random() < (0.35 + (activePet.level * 0.03))) {
            qty += 1
          }
          harvested[seedMeta.harvestItem] = (harvested[seedMeta.harvestItem] || 0) + qty
        }
        removeGardenPlot(player.jid, plot.plot_id)
      }

      addItemsBatch(player.jid, harvested)
      const completed = advanceQuestProgress(player.jid, 'garden', readyPlots.length)

      const btn = new Button(client)
        .setTitle('🌾 Panen Kebun Berhasil')
        .setBody(
          `Yeay! Kamu berhasil memanen *${readyPlots.length} Petak* kebun${foxActive ? ' *(+Bonus Rubah Hoki!)*' : ''}! 😤✨\n\n` +
          `📦 *Hasil Panen*\n${formatDropList(harvested)}\n\n` +
          `💡 _Racik hasil panenmu menjadi ramuan super di Meja Alkimia (\`.craft\`) atau jual ke Toko (\`.sell all herb\`)!_` +
          formatQuestNotice(completed)
        )
        .addReply('🌱 Tanam Lagi', '.tanam herb', { icon: 'REVIEW' })
        .addReply('🧪 Racik Ramuan', '.craft', { icon: 'REVIEW' })
        .addReply('🌾 Cek Kebun', '.kebun', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 3. TANAM BIBIT (.tanam [bibit] [jumlah] / .kebun tanam [bibit])
    if (cmd === 'tanam' || sub === 'tanam') {
      const seedRaw = cmd === 'tanam' ? sub : (args[1] || '').toLowerCase()
      const seedKey = resolveSeedKey(seedRaw)

      if (!seedKey) {
        const btn = new Button(client)
          .setTitle('🌱 Pilih Bibit untuk Ditanam')
          .setBody(
            `Ketik *.tanam [herb/berry/spore/lotus] [jumlah]* atau pilih dari stok bibitmu di bawah!\n\n` +
            formatSection('🌰 *Stok Bibit di Tas*', Object.values(SEEDS).map((s) => {
              const owned = getItemCount(player.jid, s.id)
              return `${s.emoji} *${s.name}* (\`${s.id}\`) — Punya: *${owned}x* (${Math.round(s.growMs / 60000)}m)`
            }))
          )
          .addReply('🌱 Tanam Herb', '.tanam herb', { icon: 'REVIEW' })
          .addReply('🫐 Tanam Berry', '.tanam berry', { icon: 'REVIEW' })
          .addReply('🍄 Tanam Jamur', '.tanam spore', { icon: 'REVIEW' })
          .addReply('🛒 Beli Bibit', '.shop', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const plots = getGardenPlots(player.jid)
      const usedSet = new Set(plots.map((p) => p.plot_id))
      const freePlots = []
      for (let i = 1; i <= totalSlots; i++) {
        if (!usedSet.has(i)) freePlots.push(i)
      }

      if (freePlots.length === 0) {
        return m.reply('Semua petak kebunmu lagi terisi penuh tahu! Tunggu siap panen atau perluas kebun pakai *.kebun expand*! 😤')
      }

      const ownedSeeds = getItemCount(player.jid, seedKey)
      const seedMeta = SEEDS[seedKey]
      if (ownedSeeds <= 0) {
        const itemMeta = ITEMS[seedKey]
        const btn = new Button(client)
          .setTitle('🌰 Stok Bibit Habis')
          .setBody(
            `Kamu belum punya *${seedMeta.emoji} ${seedMeta.name}* di tas!\n` +
            `Harga di toko: *${formatGold(itemMeta.buy)}* / bibit.`
          )
          .addReply(`🛒 Beli 2x ${seedMeta.name}`, `.buy ${seedKey} 2`, { icon: 'REVIEW' })
          .addReply('🛒 Buka Toko', '.shop', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const qtyArg = cmd === 'tanam' ? args[1] : args[2]
      const wantQty = Math.max(1, parseInt(qtyArg || '1', 10) || 1)
      const plantCount = Math.min(freePlots.length, ownedSeeds, wantQty)

      addItem(player.jid, seedKey, -plantCount)
      const readyAt = now + seedMeta.growMs
      for (let i = 0; i < plantCount; i++) {
        plantGardenPlot(player.jid, freePlots[i], seedKey, now, readyAt)
      }

      const completed = advanceQuestProgress(player.jid, 'garden', plantCount)
      const mins = Math.round(seedMeta.growMs / 60000)

      const btn = new Button(client)
        .setTitle('🌱 Bibit Berhasil Ditanam')
        .setBody(
          `Sip! Kamu menanam *${plantCount}x ${seedMeta.emoji} ${seedMeta.name}* di Petak ${freePlots.slice(0, plantCount).join(', ')}!\n\n` +
          formatSection('⏳ *Info Pertumbuhan*', [
            `*Waktu Panen:* ${mins} Menit lagi`,
            `*Hasil Panen:* ${ITEMS[seedMeta.harvestItem].emoji} ${ITEMS[seedMeta.harvestItem].name} (${seedMeta.qty[0]}–${seedMeta.qty[1]}x/petak)`,
            `*Sisa Bibit:* ${ownedSeeds - plantCount}x`
          ]) +
          formatQuestNotice(completed)
        )
        .addReply('🌾 Lihat Kebun', '.kebun', { icon: 'REVIEW' })
        .addReply('⛏️ Sambil Nambang', '.nambang', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 4. DASHBOARD KEBUN & ALKIMIA (.kebun / .garden / .alkimia)
    const plots = getGardenPlots(player.jid)
    const plotMap = new Map(plots.map((p) => [p.plot_id, p]))
    const plotLines = []
    let readyCount = 0

    for (let i = 1; i <= totalSlots; i++) {
      const p = plotMap.get(i)
      if (!p) {
        plotLines.push(`*Petak ${i}:* 🟫 _Kosong (Siap ditanami)_`)
        continue
      }
      const s = SEEDS[p.seed_id]
      if (now >= p.ready_at) {
        readyCount += 1
        plotLines.push(`*Petak ${i}:* ${s?.emoji || '🌿'} *${s?.name || p.seed_id}* — ✨ *SIAP PANEN!*`)
      } else {
        plotLines.push(`*Petak ${i}:* ${s?.emoji || '🌱'} ${s?.name || p.seed_id} — ⏳ *${formatRemainingTime(p.ready_at - now)}*`)
      }
    }

    const seedStocks = Object.values(SEEDS)
      .map((s) => `${s.emoji} ${s.name}: *${getItemCount(player.jid, s.id)}x*`)

    const nextCost = GARDEN_EXPANSIONS[totalSlots + 1]
    const btn = new Button(client)
      .setTitle(`🌾 Kebun Herbal (${totalSlots}/5 Petak)`)
      .setBody(
        `Tanam bibit, tunggu sambil grinding, lalu panen buat diracik di Meja Alkimia! 😤🌿\n\n` +
        formatSection('🏡 *Status Petak Lahan*', plotLines) +
        `\n\n` +
        formatSection('🌰 *Stok Bibit Kamu*', seedStocks) +
        `\n\n💡 _Cara pakai: \`.tanam herb [jumlah]\` • \`.panen\` • \`.craft mega_potion\`_`
      )

    if (readyCount > 0) {
      btn.addReply(`🌾 Panen (${readyCount})`, '.panen', { icon: 'REVIEW' })
    }
    btn.addReply('🌱 Tanam Bibit', '.tanam', { icon: 'REVIEW' })
    btn.addReply('🧪 Meja Alkimia', '.craft', { icon: 'REVIEW' })
    btn.addReply('🛒 Beli Bibit', '.shop', { icon: 'REVIEW' })
    if (nextCost) {
      btn.addReply(`📐 +Petak (${nextCost})`, '.kebun expand', { icon: 'REVIEW' })
    }
    applyCommandFooter(btn)
    return btn.send(m.chat, { quoted: m.raw })
  }
}

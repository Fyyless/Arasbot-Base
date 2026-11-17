// plugins/rpg/shop.js

import { Button } from '../../lib/messageBuilder.js'
import {
  ITEMS,
  CRATE_REWARDS,
  formatGold,
  findItem
} from '../../lib/rpg/catalog.js'
import {
  getInventory,
  getItemCount,
  addItem,
  addItemsBatch,
  updatePlayer,
  addGoldAndExp
} from '../../db/rpg.js'
import {
  applyCommandFooter,
  ensurePlayer,
  randomInt,
  formatDropList,
  formatSection,
  formatLevelUpBanner
} from '../../lib/rpg/combat.js'

const CRATE_ALIASES = {
  common: 'common_crate',
  common_crate: 'common_crate',
  biasa: 'common_crate',
  rare: 'rare_crate',
  rare_crate: 'rare_crate',
  langka: 'rare_crate',
  mythic: 'mythic_crate',
  mythic_crate: 'mythic_crate',
  mitos: 'mythic_crate',
  legendary: 'legendary_crate',
  legendary_crate: 'legendary_crate',
  legend: 'legendary_crate'
}

export default {
  command: 'shop',
  alias: ['toko', 'buy', 'beli', 'sell', 'jual', 'open', 'gacha', 'buka'],
  category: 'rpg',
  description: 'Toko Guild Adventurer, Beli/Jual Barang, & Gacha Buka Crate Harta',

  async execute(m, { client, args }) {
    const cmd = m.command
    const stats = await ensurePlayer(m, client)
    if (!stats) return

    const { player } = stats

    // 1. GACHA BUKA CRATE (.open / .gacha / .buka)
    if (['open', 'gacha', 'buka'].includes(cmd)) {
      const rawType = (args[0] || '').toLowerCase()
      const crateId = CRATE_ALIASES[rawType]

      if (!crateId) {
        const cCommon = getItemCount(m.sender, 'common_crate')
        const cRare = getItemCount(m.sender, 'rare_crate')
        const cMythic = getItemCount(m.sender, 'mythic_crate')
        const cLegend = getItemCount(m.sender, 'legendary_crate')

        const btn = new Button(client)
          .setTitle('📦 Gacha Peti Harta')
          .setBody(
            `Pilih peti harta yang mau kamu buka! Semoga aja nggak zonk ya, baka~ 😤✨\n\n` +
            formatSection('🧰 *Stok Peti di Tas*', [
              `📦 *Common Crate:* ${cCommon}x`,
              `🎁 *Rare Crate:* ${cRare}x`,
              `🧰 *Mythic Crate:* ${cMythic}x`,
              `👑 *Legendary Crate:* ${cLegend}x`
            ]) +
            `\n\n💡 _Atau ketik \`.open [jenis] [jumlah]\` untuk buka langsung._`
          )

        if (cCommon > 0) btn.addReply('📦 Buka Common', '.open common 1', { icon: 'REVIEW' })
        if (cRare > 0) btn.addReply('🎁 Buka Rare', '.open rare 1', { icon: 'REVIEW' })
        if (cMythic > 0) btn.addReply('🧰 Buka Mythic', '.open mythic 1', { icon: 'REVIEW' })
        if (cLegend > 0) btn.addReply('👑 Buka Legendary', '.open legendary 1', { icon: 'REVIEW' })
        btn.addReply('🛒 Beli Crate', '.shop', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      const owned = getItemCount(m.sender, crateId)
      const crateMeta = ITEMS[crateId]

      if (owned <= 0) {
        return m.reply(
          `Hmph! Kamu nggak punya *${crateMeta.emoji} ${crateMeta.name}* di tas tahu!\n` +
          `Cari dulu lewat *.dungeon*, *.nambang*, *.mancing*, atau beli di *.shop*! 😤`
        )
      }

      const reqQty = (args[1] || '').toLowerCase() === 'all'
        ? Math.min(25, owned)
        : Math.max(1, Math.min(25, parseInt(args[1] || '1', 10) || 1))
      const openCount = Math.min(owned, reqQty)

      const rewardTable = CRATE_REWARDS[crateId]
      let totalGold = 0
      let totalExp = 0
      const totalDrops = {}

      for (let i = 0; i < openCount; i++) {
        totalGold += randomInt(rewardTable.gold[0], rewardTable.gold[1])
        totalExp += randomInt(rewardTable.exp[0], rewardTable.exp[1])

        for (const d of rewardTable.drops) {
          if (Math.random() < d.chance) {
            const q = randomInt(d.qty[0], d.qty[1])
            totalDrops[d.id] = (totalDrops[d.id] || 0) + q
          }
        }
      }

      addItem(m.sender, crateId, -openCount)
      addItemsBatch(m.sender, totalDrops)
      const res = addGoldAndExp(m.sender, totalGold, totalExp)
      const remainingCrate = owned - openCount

      const btn = new Button(client)
        .setTitle(`🎉 Hasil Buka ${crateMeta.name}`)
        .setBody(
          `Hmph, lumayan hoki juga kamu buka *${openCount}x ${crateMeta.emoji} ${crateMeta.name}*! Jangan sombong dulu ya! 😤✨\n\n` +
          formatSection('💰 *Hadiah Utama*', [
            `🪙 *Gold:* +${formatGold(totalGold)}`,
            `✨ *EXP:* +${totalExp} EXP`,
            `📦 *Sisa ${crateMeta.name}:* ${remainingCrate}x`
          ]) +
          `\n\n🎁 *Item Diperoleh*\n${formatDropList(totalDrops)}` +
          formatLevelUpBanner(res)
        )

      if (remainingCrate > 0) {
        btn.addReply('🔁 Buka 1x Lagi', `.open ${crateId} 1`, { icon: 'REVIEW' })
        if (remainingCrate > 1) {
          btn.addReply('📦 Buka Semua', `.open ${crateId} all`, { icon: 'REVIEW' })
        }
      }
      btn.addReply('🎒 Isi Tas', '.inv', { icon: 'REVIEW' })
      btn.addReply('🏦 Simpan Gold', '.nabung all', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 2. BELI BARANG DI TOKO (.buy / .beli)
    if (['buy', 'beli'].includes(cmd)) {
      const itemQuery = args[0]
      if (!itemQuery) {
        return m.reply('B-Baka! Ketik nama barang yang mau dibeli dong! Contoh: *.buy potion 5* atau *.buy bait 20* 😤')
      }

      const item = findItem(itemQuery)
      if (!item || !item.buy || item.buy <= 0) {
        return m.reply(`Barang *"${itemQuery}"* nggak dijual di Toko Guild! Cek daftar barang di *.shop* dulu ya! 😒`)
      }

      const qty = Math.max(1, Math.min(500, parseInt(args[1] || '1', 10) || 1))
      const totalCost = item.buy * qty

      if (player.gold < totalCost) {
        return m.reply(
          `💸 *UANG DOMPET KURANG*\n\n` +
          `Jangan maksain beli kalau uangnya belum cukup, baka! 😤\n\n` +
          formatSection('🧾 *Rincian Belanja*', [
            `*Item:* ${qty}x ${item.emoji} ${item.name}`,
            `*Total Harga:* ${formatGold(totalCost)}`,
            `*Dompet Kamu:* ${formatGold(player.gold)}`
          ])
        )
      }

      updatePlayer(m.sender, { gold: player.gold - totalCost })
      addItem(m.sender, item.id, qty)

      return m.reply(
        `🛒 *PEMBELIAN BERHASIL*\n\n` +
        `Hmph, makasih udah belanja! Barangmu udah aku masukin ke tas ya! 😤✨\n\n` +
        formatSection('🧾 *Struk Toko Guild*', [
          `*Barang:* ${qty}x ${item.emoji} ${item.name}`,
          `*Total Bayar:* -${formatGold(totalCost)}`,
          `*Sisa Dompet:* ${formatGold(player.gold - totalCost)}`
        ])
      )
    }

    // 3. JUAL BARANG KE TOKO (.sell / .jual)
    if (['sell', 'jual'].includes(cmd)) {
      const firstArg = (args[0] || '').toLowerCase()

      if (!firstArg) {
        return m.reply(
          `💰 *PANDUAN JUAL BARANG*\n\n` +
          formatSection('📜 *Format Perintah*', [
            `\`.sell [item] [jumlah/all]\` — Jual 1 jenis item`,
            `\`.sell all fish\` — Jual semua ikan`,
            `\`.sell all ore\` — Jual semua hasil tambang`,
            `\`.sell all hunt\` — Jual semua hasil buruan`,
            `\`.sell all wood\` — Jual semua kayu`,
            `\`.sell all\` — Jual semua material grinding`
          ])
        )
      }

      if (firstArg === 'all') {
        const subCategory = (args[1] || '').toLowerCase()
        const validCats = ['fish', 'ore', 'hunt', 'wood', 'herb']
        const targetCats = validCats.includes(subCategory) ? [subCategory] : validCats

        const inv = getInventory(m.sender)
        const soldItems = {}
        const deductMap = {}
        let totalEarned = 0

        for (const row of inv) {
          const meta = ITEMS[row.item_id]
          if (!meta || !targetCats.includes(meta.category) || !meta.sell || row.amount <= 0) continue

          soldItems[row.item_id] = row.amount
          deductMap[row.item_id] = -row.amount
          totalEarned += meta.sell * row.amount
        }

        if (totalEarned <= 0) {
          return m.reply('Hmph! Nggak ada hasil grinding di tasmu yang bisa dijual tahu! 😤')
        }

        addItemsBatch(m.sender, deductMap)
        const updated = updatePlayer(m.sender, { gold: player.gold + totalEarned })

        const btn = new Button(client)
          .setTitle('💰 Penjualan Berhasil')
          .setBody(
            `Nih hasil jual barangmu ke pedagang Guild! Cepat simpan ke Bank biar nggak dirampok! 😤🪙\n\n` +
            `📦 *Barang Terjual*\n${formatDropList(soldItems)}\n\n` +
            formatSection('💵 *Keuangan*', [
              `🪙 *Pendapatan:* +${formatGold(totalEarned)}`,
              `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
            ])
          )
          .addReply('🏦 Simpan ke Bank', '.nabung all', { icon: 'REVIEW' })
          .addReply('🎒 Isi Tas', '.inv', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      const item = findItem(firstArg)
      if (!item || !item.sell) {
        return m.reply(`Barang *"${firstArg}"* tidak ditemukan atau tidak bisa dijual, baka! 😒`)
      }

      const owned = getItemCount(m.sender, item.id)
      if (owned <= 0) {
        return m.reply(`Kamu nggak punya *${item.emoji} ${item.name}* di tasmu tahu! 😤`)
      }

      const secondArg = (args[1] || '1').toLowerCase()
      const qty = secondArg === 'all'
        ? owned
        : Math.max(1, Math.min(owned, parseInt(secondArg, 10) || 1))

      const earned = item.sell * qty
      addItem(m.sender, item.id, -qty)
      const updated = updatePlayer(m.sender, { gold: player.gold + earned })

      return m.reply(
        `💰 *PENJUALAN BERHASIL*\n\n` +
        formatSection('🧾 *Rincian Transaksi*', [
          `*Terjual:* ${qty}x ${item.emoji} ${item.name}`,
          `*Pendapatan:* +${formatGold(earned)}`,
          `*Saldo Dompet:* ${formatGold(updated.gold)}`
        ])
      )
    }

    // 4. TAMPILAN KATALOG TOKO GUILD (.shop / .toko)
    const buyableItems = Object.values(ITEMS).filter((i) => i.buy > 0)
    const consumablesRows = buyableItems
      .filter((i) => i.category === 'consumable')
      .map((i) => `${i.emoji} *${i.name}* (\`${i.id}\`) — ${formatGold(i.buy)}`)

    const cratesRows = buyableItems
      .filter((i) => i.category === 'crate')
      .map((i) => `${i.emoji} *${i.name}* (\`${i.id}\`) — ${formatGold(i.buy)}`)

    const seedsRows = buyableItems
      .filter((i) => i.category === 'seed')
      .map((i) => `${i.emoji} *${i.name}* (\`${i.id}\`) — ${formatGold(i.buy)}`)

    const materialsRows = buyableItems
      .filter((i) => !['consumable', 'crate', 'seed'].includes(i.category))
      .map((i) => `${i.emoji} *${i.name}* (\`${i.id}\`) — Beli ${formatGold(i.buy)}`)

    const shopBody =
      `Selamat datang di Toko Guild! Mau beli apa? Jangan cuma lihat-lihat doang ya! 😤🛒\n\n` +
      `🪙 *Dompet Kamu:* ${formatGold(player.gold)}\n\n` +
      formatSection('🧪 *Obat, Energi & Umpan*', consumablesRows) +
      `\n\n` +
      formatSection('🌱 *Bibit Kebun Herbal*', seedsRows) +
      `\n\n` +
      formatSection('📦 *Peti Harta (Gacha Crate)*', cratesRows) +
      `\n\n` +
      formatSection('⛏️ *Material Blacksmith*', materialsRows) +
      `\n\n💡 _Gunakan \`.buy [id] [jumlah]\` atau pilih lewat menu cepat di bawah!_`

    const btn = new Button(client)
      .setTitle('🛒 Toko Adventurer Guild')
      .setBody(shopBody)

    btn.addSelection('🛍️ Beli Cepat dari Toko')
      .makeSection('🧪 Obat & Suplai Grinding', 'Penting')
      .makeRow('', '🧪 5x HP Potion', '750 Gold • Pulihkan +90 HP/botol', '.buy potion 5')
      .makeRow('', '🍷 3x Mega Potion', '1.260 Gold • Pulihkan +280 HP/botol', '.buy mega_potion 3')
      .makeRow('', '⚡ 5x Energy Elixir', '1.000 Gold • Pulihkan +55 Stamina', '.buy energy_drink 5')
      .makeRow('', '🪱 20x Umpan Pancing', '600 Gold • Umpan wajib .mancing', '.buy bait 20')
      .makeRow('', '🦴 5x Makanan Pet', '600 Gold • Makanan untuk .feed', '.buy pet_food 5')
      .makeSection('🌱 Bibit Kebun (.kebun)', 'Alkimia')
      .makeRow('', '🌱 2x Bibit Herb', '240 Gold • Panen 10 menit', '.buy herb_seed 2')
      .makeRow('', '🫐 2x Bibit Mana Berry', '520 Gold • Panen 20 menit', '.buy berry_seed 2')
      .makeRow('', '🍄 2x Bibit Jamur Kuno', '1.040 Gold • Panen 35 menit', '.buy spore_seed 2')
      .makeRow('', '🌸 1x Bibit Bunga Naga', '1.200 Gold • Bahan Elixir Raja', '.buy lotus_seed 1')
      .makeSection('📦 Peti Harta (Gacha)', 'Jackpot')
      .makeRow('', '📦 Common Crate', '500 Gold • Peti harta dasar', '.buy common_crate 1')
      .makeRow('', '🎁 Rare Crate', '1.800 Gold • Peti harta langka', '.buy rare_crate 1')
      .makeRow('', '🧰 Mythic Crate', '5.500 Gold • Peti harta epik', '.buy mythic_crate 1')
      .makeRow('', '👑 Legendary Crate', '15.000 Gold • Peti harta kaisar', '.buy legendary_crate 1')

    btn.addReply('💰 Jual Hasil Grinding', '.sell all', { icon: 'REVIEW' })
    btn.addReply('📦 Buka Crate', '.open', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

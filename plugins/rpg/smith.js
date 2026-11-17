// plugins/rpg/smith.js

import { Button } from '../../lib/messageBuilder.js'
import {
  ITEMS,
  TOOL_SLOTS,
  TOOL_TIERS,
  CRAFT_RECIPES,
  formatGold
} from '../../lib/rpg/catalog.js'
import {
  getItemCount,
  addItem,
  addItemsBatch,
  updatePlayer,
  saveTool,
  advanceQuestProgress
} from '../../db/rpg.js'
import { applyCommandFooter, ensurePlayer, formatSection, formatQuestNotice } from '../../lib/rpg/combat.js'

const SLOT_ALIASES = {
  weapon: 'weapon',
  senjata: 'weapon',
  pedang: 'weapon',
  sword: 'weapon',
  armor: 'armor',
  zirah: 'armor',
  baju: 'armor',
  pickaxe: 'pickaxe',
  beliung: 'pickaxe',
  pick: 'pickaxe',
  fishingrod: 'fishingrod',
  rod: 'fishingrod',
  pancing: 'fishingrod',
  pancingan: 'fishingrod',
  axe: 'axe',
  kapak: 'axe'
}

export default {
  command: 'upgrade',
  alias: ['up', 'repair', 'perbaiki', 'tempa', 'enhance', 'craft', 'masak', 'racik', 'blacksmith', 'smith'],
  category: 'rpg',
  description: 'Bengkel Blacksmith: Upgrade Tier Alat, Tempa (+1 s/d +10), Repair, & Crafting/Masak',

  async execute(m, { client, args }) {
    const cmd = m.command
    const stats = await ensurePlayer(m, client)
    if (!stats) return

    const { player, tools } = stats

    // 1. REPAIR / PERBAIKI ALAT (.repair [slot/all])
    if (['repair', 'perbaiki'].includes(cmd)) {
      const targetArg = (args[0] || 'all').toLowerCase()
      const discountMult = player.role === 'mage' ? 0.8 : 1.0

      if (targetArg === 'all') {
        let totalCost = 0
        const toRepair = []

        for (const [slotKey, tool] of Object.entries(tools)) {
          const missing = tool.max_dur - tool.durability
          if (missing > 0) {
            const tierMeta = TOOL_TIERS[tool.tier] || TOOL_TIERS[1]
            const cost = Math.max(10, Math.round(missing * tierMeta.repairCostPerDur * discountMult))
            totalCost += cost
            toRepair.push({ slotKey, tool, cost })
          }
        }

        if (toRepair.length === 0) {
          return m.reply('✨ Semua peralatanmu masih utuh 100% tahu! Nggak perlu diperbaiki! 😤🔨')
        }

        if (player.gold < totalCost) {
          return m.reply(
            `💸 Biaya perbaikan seluruh alat *${formatGold(totalCost)}*, ` +
            `tapi dompetmu cuma ada *${formatGold(player.gold)}*, baka! 😤`
          )
        }

        for (const item of toRepair) {
          saveTool(m.sender, item.slotKey, item.tool.tier, item.tool.level, item.tool.max_dur, item.tool.max_dur)
        }
        updatePlayer(m.sender, { gold: player.gold - totalCost })

        const repairedNames = toRepair.map((r) => `${TOOL_SLOTS[r.slotKey].emoji} ${TOOL_SLOTS[r.slotKey].name}`).join(', ')
        return m.reply(
          `🔨 *PERBAIKAN SELESAI*\n\n` +
          `Hmph, semua alatmu udah kinclong lagi tuh! Jangan dipake sembarangan ya! 😤✨\n\n` +
          formatSection('🔧 *Detail Repair*', [
            `*Diperbaiki:* ${repairedNames}`,
            `*Total Biaya:* -${formatGold(totalCost)}${player.role === 'mage' ? ' _(Diskon Mage 20%)_' : ''}`,
            `*Ketahanan:* 100% Penuh`
          ])
        )
      }

      const slotKey = SLOT_ALIASES[targetArg]
      if (!slotKey) {
        return m.reply('Pilih alat yang mau diperbaiki: *.repair [weapon/armor/pickaxe/rod/axe/all]* 😤')
      }

      const tool = tools[slotKey]
      const missing = tool.max_dur - tool.durability
      if (missing <= 0) {
        return m.reply(`✨ *${TOOL_SLOTS[slotKey].emoji} ${TOOL_SLOTS[slotKey].name}* kamu masih utuh (*${tool.durability}/${tool.max_dur}*) tahu!`)
      }

      const tierMeta = TOOL_TIERS[tool.tier] || TOOL_TIERS[1]
      const cost = Math.max(10, Math.round(missing * tierMeta.repairCostPerDur * discountMult))

      if (player.gold < cost) {
        return m.reply(`💸 Butuh *${formatGold(cost)}* buat memperbaiki *${TOOL_SLOTS[slotKey].name}*, dompetmu kurang!`)
      }

      saveTool(m.sender, slotKey, tool.tier, tool.level, tool.max_dur, tool.max_dur)
      updatePlayer(m.sender, { gold: player.gold - cost })

      return m.reply(
        `🔨 *PERBAIKAN SELESAI*\n\n` +
        formatSection('🔧 *Detail Repair*', [
          `*Alat:* ${TOOL_SLOTS[slotKey].emoji} ${TOOL_SLOTS[slotKey].name}`,
          `*Ketahanan:* ${tool.max_dur}/${tool.max_dur}`,
          `*Biaya:* -${formatGold(cost)}`
        ])
      )
    }

    // 2. CRAFTING & MASAK (.craft / .masak / .racik)
    if (['craft', 'masak', 'racik'].includes(cmd)) {
      const recipeKey = (args[0] || '').toLowerCase()
      const recipe = CRAFT_RECIPES[recipeKey]

      if (!recipe) {
        const sections = Object.values(CRAFT_RECIPES).map((r) => {
          const itemMeta = ITEMS[r.resultItem]
          const mats = Object.entries(r.materials)
            .map(([id, q]) => `${ITEMS[id]?.name || id} x${q} (Punya ${getItemCount(m.sender, id)})`)
            .join(', ')
          return formatSection(`${itemMeta.emoji} *${itemMeta.name}* (\`.craft ${r.id}\`)`, [
            `*Hasil:* ${r.resultQty}x ${itemMeta.name}`,
            `*Biaya:* ${formatGold(r.goldCost)}`,
            `*Bahan:* ${mats}`
          ])
        })

        const btn = new Button(client)
          .setTitle('🍳 Dapur, Crafting & Alkimia')
          .setBody(
            `Mau masak, merakit peti, atau meracik ramuan Alkimia? Cek bahanmu di bawah sebelum mulai ya! 😤🔥\n\n` +
            sections.join('\n\n')
          )

        btn.addSelection('📜 Pilih Resep Crafting / Alkimia')
          .makeSection('🍳 Masak & Rakitan Dasar', 'Umum')
          .makeRow('', '🥩 Masak Steak', '2 Daging + 1 Kayu (+60 HP, +35⚡)', '.craft steak 1')
          .makeRow('', '🧪 Racik HP Potion', '2 Ikan Teri + 1 Kayu (2 botol)', '.craft potion 1')
          .makeRow('', '🎁 Rakit Rare Crate', '5 Oak + 4 Besi + 3 Kulit', '.craft rare_crate 1')
          .makeRow('', '🧰 Rakit Mythic Crate', '3 Kayu Roh + 5 Emas + 4 Taring', '.craft mythic_crate 1')
          .makeSection('🧪 Ramuan Alkimia Kebun', 'Spesial')
          .makeRow('', '🍷 Mega Potion (x2)', '2 Red Herb + 1 HP Potion (+280 HP)', '.craft mega_potion 1')
          .makeRow('', '⚡💧 Energy Surge (x2)', '2 Mana Berry + 1 Energy (+120⚡)', '.craft energy_surge 1')
          .makeRow('', '👑✨ Elixir Raja (x1)', 'Dragon Lotus + 2 Jamur + Mega Potion', '.craft elixir_raja 1')

        btn.addReply('🥩 Masak Steak', '.craft steak 1', { icon: 'REVIEW' })
          .addReply('🍷 Mega Potion', '.craft mega_potion 1', { icon: 'REVIEW' })
          .addReply('⚡ Energy Surge', '.craft energy_surge 1', { icon: 'REVIEW' })
          .addReply('🌾 Kebun Herbal', '.kebun', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      const qty = Math.max(1, Math.min(20, parseInt(args[1] || '1', 10) || 1))
      const totalGoldCost = recipe.goldCost * qty

      if (player.gold < totalGoldCost) {
        return m.reply(`💸 Dompetmu kurang! Butuh *${formatGold(totalGoldCost)}* buat bikin *${qty}x* item ini, baka!`)
      }

      const missingList = []
      const deductMap = {}

      for (const [matId, reqQty] of Object.entries(recipe.materials)) {
        const needed = reqQty * qty
        const owned = getItemCount(m.sender, matId)
        if (owned < needed) {
          missingList.push(`${ITEMS[matId]?.emoji || ''} *${ITEMS[matId]?.name || matId}:* ${owned}/${needed}`)
        } else {
          deductMap[matId] = -needed
        }
      }

      if (missingList.length > 0) {
        return m.reply(
          `❌ *BAHAN CRAFTING KURANG*\n\n` +
          formatSection('📦 *Bahan yang Kurang*', missingList)
        )
      }

      const outQty = recipe.resultQty * qty
      const outMeta = ITEMS[recipe.resultItem]

      addItemsBatch(m.sender, deductMap)
      addItem(m.sender, recipe.resultItem, outQty)
      updatePlayer(m.sender, { gold: player.gold - totalGoldCost })
      const completed = advanceQuestProgress(m.sender, 'craft', qty)

      return m.reply(
        `✨ *CRAFTING BERHASIL*\n\n` +
        formatSection('🍳 *Hasil Rakitan*', [
          `*Dibuat:* ${outQty}x ${outMeta.emoji} ${outMeta.name}`,
          `*Biaya:* -${formatGold(totalGoldCost)}`
        ]) +
        formatQuestNotice(completed)
      )
    }

    // 3. TEMPA / ENHANCE LEVEL ALAT +1 s/d +10 (.tempa / .enhance)
    if (['tempa', 'enhance'].includes(cmd)) {
      const slotKey = SLOT_ALIASES[(args[0] || '').toLowerCase()]
      if (!slotKey) {
        const btn = new Button(client)
          .setTitle('🔥 Tempa Peralatan (+1 s/d +10)')
          .setBody(
            `Menempa alat bikin efeknya naik tajam (+12% Stat Tempur / +8% Hasil Kerja). Tenang, kalau gagal alatmu nggak bakal hancur! 😤🔨\n\n` +
            formatSection('📊 *Level Tempa Saat Ini*', [
              `⚔️ *Senjata:* +${tools.weapon.level}/10`,
              `🛡️ *Armor:* +${tools.armor.level}/10`,
              `⛏️ *Pickaxe:* +${tools.pickaxe.level}/10`,
              `🎣 *Fishing Rod:* +${tools.fishingrod.level}/10`,
              `🪓 *Axe:* +${tools.axe.level}/10`
            ])
          )
          .addReply('⚔️ Tempa Senjata', '.tempa weapon', { icon: 'REVIEW' })
          .addReply('🛡️ Tempa Armor', '.tempa armor', { icon: 'REVIEW' })
          .addReply('⛏️ Tempa Pickaxe', '.tempa pickaxe', { icon: 'REVIEW' })
          .addReply('🎣 Tempa Rod', '.tempa fishingrod', { icon: 'REVIEW' })
          .addReply('🪓 Tempa Axe', '.tempa axe', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      const tool = tools[slotKey]
      const slotMeta = TOOL_SLOTS[slotKey]

      if (tool.level >= 10) {
        return m.reply(`🌟 *${slotMeta.emoji} ${slotMeta.name}* kamu udah mentok di level tempa *+10* tahu!`)
      }

      const nextLvl = tool.level + 1
      const goldCost = nextLvl * 650 * tool.tier
      const coalNeeded = nextLvl * 2
      const ironNeeded = nextLvl

      const coalOwned = getItemCount(m.sender, 'coal')
      const ironOwned = getItemCount(m.sender, 'iron')

      if (player.gold < goldCost || coalOwned < coalNeeded || ironOwned < ironNeeded) {
        return m.reply(
          `❌ *SYARAT TEMPA +${nextLvl} BELUM CUKUP*\n\n` +
          formatSection('🔨 *Kebutuhan Tempa*', [
            `🪙 *Gold:* ${formatGold(player.gold)} / ${formatGold(goldCost)}`,
            `⚫ *Batu Bara:* ${coalOwned}/${coalNeeded}x`,
            `⛓️ *Bijih Besi:* ${ironOwned}/${ironNeeded}x`
          ])
        )
      }

      addItemsBatch(m.sender, { coal: -coalNeeded, iron: -ironNeeded })
      updatePlayer(m.sender, { gold: player.gold - goldCost })

      const successChance = Math.max(0.40, 1.0 - (tool.level * 0.06))
      const isSuccess = Math.random() < successChance

      if (isSuccess) {
        saveTool(m.sender, slotKey, tool.tier, nextLvl, tool.max_dur, tool.max_dur)
        return m.reply(
          `🔥 *TEMPA BERHASIL (+${tool.level} ➔ +${nextLvl})*\n\n` +
          `Wih, mantap juga! *${slotMeta.emoji} ${slotMeta.name}* kamu sukses naik ke *+${nextLvl}* dan ketahanannya pulih penuh! 😤✨`
        )
      }

      return m.reply(
        `💨 *TEMPA GAGAL*\n\n` +
        `Ugh, kurang beruntung nih! Tapi tenang aja, *${slotMeta.emoji} ${slotMeta.name}* kamu tetap aman di level *+${tool.level}* kok! 😣`
      )
    }

    // 4. UPGRADE TIER ALAT (.upgrade / .up [slot])
    const slotKey = SLOT_ALIASES[(args[0] || '').toLowerCase()]
    if (!slotKey) {
      const sections = Object.entries(TOOL_SLOTS).map(([key, meta]) => {
        const t = tools[key]
        const curTier = TOOL_TIERS[t.tier]
        const nxtTier = TOOL_TIERS[t.tier + 1]
        if (!nxtTier) {
          return formatSection(`${meta.emoji} *${meta.name}*`, [
            `*Tier:* ${curTier.emoji} ${curTier.name} *(Maksimal)*`
          ])
        }
        const reqItems = Object.entries(nxtTier.upgradeCost.items)
          .map(([id, q]) => `${ITEMS[id]?.name || id} x${q}`)
          .join(', ')
        return formatSection(`${meta.emoji} *${meta.name}* (${curTier.name} ➔ ${nxtTier.name})`, [
          `*Biaya:* ${formatGold(nxtTier.upgradeCost.gold)}`,
          `*Bahan:* ${reqItems}`
        ])
      })

      const btn = new Button(client)
        .setTitle('⬆️ Upgrade Tier Peralatan')
        .setBody(
          `Tingkatkan Tier alatmu dari *Kayu ➔ Besi ➔ Emas ➔ Berlian ➔ Mythril* biar makin sakit & deras hasilnya! 😤🔨\n\n` +
          sections.join('\n\n')
        )
        .addReply('⚔️ Upgrade Senjata', '.upgrade weapon', { icon: 'REVIEW' })
        .addReply('🛡️ Upgrade Armor', '.upgrade armor', { icon: 'REVIEW' })
        .addReply('⛏️ Upgrade Pickaxe', '.upgrade pickaxe', { icon: 'REVIEW' })
        .addReply('🎣 Upgrade Rod', '.upgrade fishingrod', { icon: 'REVIEW' })
        .addReply('🪓 Upgrade Axe', '.upgrade axe', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    const tool = tools[slotKey]
    const slotMeta = TOOL_SLOTS[slotKey]
    const nextTier = TOOL_TIERS[tool.tier + 1]

    if (!nextTier) {
      return m.reply(`🌟 *${slotMeta.emoji} ${slotMeta.name}* kamu udah mentok di Tier tertinggi (*🔮 Mythril*) tahu!`)
    }

    const { gold: goldCost, items: reqItems } = nextTier.upgradeCost
    const missingMats = []
    const deductMap = {}

    for (const [itemId, reqQty] of Object.entries(reqItems)) {
      const owned = getItemCount(m.sender, itemId)
      if (owned < reqQty) {
        missingMats.push(`${ITEMS[itemId]?.emoji || ''} *${ITEMS[itemId]?.name || itemId}:* ${owned}/${reqQty}`)
      } else {
        deductMap[itemId] = -reqQty
      }
    }

    if (player.gold < goldCost || missingMats.length > 0) {
      return m.reply(
        `❌ *BAHAN UPGRADE KURANG*\n\n` +
        `Belum cukup buat upgrade ke *${nextTier.emoji} ${nextTier.name}*, baka! 😤\n\n` +
        formatSection('📦 *Kekurangan Syarat*', [
          `🪙 *Gold:* ${formatGold(player.gold)} / ${formatGold(goldCost)}`,
          ...missingMats
        ])
      )
    }

    addItemsBatch(m.sender, deductMap)
    updatePlayer(m.sender, { gold: player.gold - goldCost })
    saveTool(m.sender, slotKey, nextTier.tier, tool.level, nextTier.maxDur, nextTier.maxDur)

    return m.reply(
      `🎉 *UPGRADE TIER BERHASIL*\n\n` +
      `Hmph! Selamat ya, *${slotMeta.name}* kamu berhasil ditempa ke Tier baru! 😤✨\n\n` +
      formatSection('✨ *Detail Alat Baru*', [
        `*Alat:* ${nextTier.emoji} ${slotMeta.name} ${nextTier.name} +${tool.level}`,
        `*Ketahanan Baru:* ${nextTier.maxDur}/${nextTier.maxDur}`
      ])
    )
  }
}

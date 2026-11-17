// plugins/rpg/profile.js

import { Button } from '../../lib/messageBuilder.js'
import {
  ITEMS,
  TOOL_SLOTS,
  TOOL_TIERS,
  PETS,
  formatGold,
  expRequiredForLevel,
  findItem
} from '../../lib/rpg/catalog.js'
import {
  getPlayerStats,
  getInventory,
  getItemCount,
  addItem,
  updatePlayer
} from '../../db/rpg.js'
import { applyCommandFooter, ensurePlayer, formatSection, resolveRpgTarget } from '../../lib/rpg/combat.js'
import { renderProfileCard } from '../../lib/rpg/card.js'

export default {
  command: 'profile',
  alias: ['me', 'stat', 'status', 'inv', 'tas', 'bag', 'inventory', 'alat', 'equip', 'tools', 'heal', 'makan', 'use'],
  category: 'rpg',
  description: 'Cek Kartu Profil Adventurer, Isi Tas (Inventory), Status Alat, & Heal/Makan',

  async execute(m, { client, args }) {
    const cmd = m.command

    // 1. HEAL / MINUM POTION / MAKAN STEAK (.heal / .makan / .use)
    if (['heal', 'makan', 'use'].includes(cmd)) {
      const stats = await ensurePlayer(m, client)
      if (!stats) return

      const { player, totalMaxHp } = stats
      const rawChoice = (args[0] || '').toLowerCase()
      const qty = Math.max(1, Math.min(20, parseInt(args[1] || '1', 10) || 1))

      let itemKey = null
      if (rawChoice) {
        const found = findItem(rawChoice)
        if (found && found.category === 'consumable' && (found.healHp || found.healStamina)) {
          itemKey = found.id
        }
      } else {
        const needHp = player.hp < totalMaxHp
        const needStam = player.stamina < player.max_stamina

        if (cmd === 'makan' && getItemCount(m.sender, 'steak') > 0) {
          itemKey = 'steak'
        } else if (needHp && getItemCount(m.sender, 'potion') > 0) {
          itemKey = 'potion'
        } else if (needHp && getItemCount(m.sender, 'mega_potion') > 0) {
          itemKey = 'mega_potion'
        } else if (needStam && getItemCount(m.sender, 'energy_drink') > 0) {
          itemKey = 'energy_drink'
        } else if (needStam && getItemCount(m.sender, 'energy_surge') > 0) {
          itemKey = 'energy_surge'
        } else if ((needHp || needStam) && getItemCount(m.sender, 'elixir_raja') > 0) {
          itemKey = 'elixir_raja'
        } else if ((needHp || needStam) && getItemCount(m.sender, 'steak') > 0) {
          itemKey = 'steak'
        }
      }

      if (!itemKey) {
        const pCount = getItemCount(m.sender, 'potion')
        const mpCount = getItemCount(m.sender, 'mega_potion')
        const edCount = getItemCount(m.sender, 'energy_drink')
        const esCount = getItemCount(m.sender, 'energy_surge')
        const erCount = getItemCount(m.sender, 'elixir_raja')
        const stCount = getItemCount(m.sender, 'steak')

        const btn = new Button(client)
          .setTitle('🧪 Pemulihan HP & Stamina')
          .setBody(
            `Pilih obat atau makanan dari tasmu untuk memulihkan diri!\n\n` +
            formatSection('💓 *Kondisi Saat Ini*', [
              `❤️ *HP:* ${player.hp}/${totalMaxHp}`,
              `⚡ *Stamina:* ${player.stamina}/${player.max_stamina}`
            ]) +
            `\n\n` +
            formatSection('🎒 *Stok Pemulihan*', [
              `🧪 *HP Potion (+90 HP):* ${pCount}x`,
              `🍷 *Mega Potion (+280 HP):* ${mpCount}x`,
              `⚡ *Energy Elixir (+55 Stamina):* ${edCount}x`,
              `⚡💧 *Energy Surge (+120 Stamina):* ${esCount}x`,
              `👑✨ *Elixir Raja (+600 HP, +150⚡):* ${erCount}x`,
              `🥩 *Daging Panggang (+60 HP, +35⚡):* ${stCount}x`
            ])
          )

        if (pCount > 0) btn.addReply('🧪 Minum Potion', '.heal potion 1', { icon: 'REVIEW' })
        if (mpCount > 0) btn.addReply('🍷 Mega Potion', '.heal mega_potion 1', { icon: 'REVIEW' })
        if (edCount > 0) btn.addReply('⚡ Minum Energy', '.heal energy_drink 1', { icon: 'REVIEW' })
        if (esCount > 0) btn.addReply('💧 Energy Surge', '.heal energy_surge 1', { icon: 'REVIEW' })
        if (erCount > 0) btn.addReply('👑 Elixir Raja', '.heal elixir_raja 1', { icon: 'REVIEW' })
        if (stCount > 0) btn.addReply('🥩 Makan Steak', '.heal steak 1', { icon: 'REVIEW' })
        btn.addReply('🛒 Buka Toko', '.shop', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      const owned = getItemCount(m.sender, itemKey)
      if (owned <= 0) {
        return m.reply(`Stok *${ITEMS[itemKey].emoji} ${ITEMS[itemKey].name}* di tasmu habis! Beli dulu di *.shop*, baka! 😤`)
      }

      const useCount = Math.min(owned, qty)
      const itemMeta = ITEMS[itemKey]

      const mageMult = player.role === 'mage' ? 1.35 : 1.0
      const hpGain = Math.round((itemMeta.healHp || 0) * useCount * mageMult)
      const stamGain = Math.round((itemMeta.healStamina || 0) * useCount * mageMult)

      const newHp = Math.min(totalMaxHp, player.hp + hpGain)
      const newStam = Math.min(player.max_stamina, player.stamina + stamGain)

      addItem(m.sender, itemKey, -useCount)
      updatePlayer(m.sender, { hp: newHp, stamina: newStam })

      return m.reply(
        `✨ *PEMULIHAN BERHASIL*\n\n` +
        `Kamu menggunakan *${useCount}x ${itemMeta.emoji} ${itemMeta.name}*${player.role === 'mage' ? ' *(Bonus Pasif Mage +35%)*' : ''}.\n\n` +
        formatSection('💓 *Kondisi Terbaru*', [
          `❤️ *HP:* ${player.hp} ➔ *${newHp}/${totalMaxHp}* (+${newHp - player.hp})`,
          `⚡ *Stamina:* ${player.stamina} ➔ *${newStam}/${player.max_stamina}* (+${newStam - player.stamina})`
        ])
      )
    }

    // 2. CEK ISI TAS / INVENTORY (.inv / .tas / .bag)
    if (['inv', 'tas', 'bag', 'inventory'].includes(cmd)) {
      const stats = await ensurePlayer(m, client)
      if (!stats) return

      const rows = getInventory(m.sender)
      const groups = {
        consumable: [],
        crate: [],
        ore: [],
        fish: [],
        hunt: [],
        wood: []
      }

      let totalSellValue = 0

      for (const r of rows) {
        const meta = ITEMS[r.item_id]
        if (!meta) continue
        const line = `${meta.emoji} *${meta.name}:* x${r.amount}`
        if (groups[meta.category]) {
          groups[meta.category].push(line)
        }
        if (['ore', 'fish', 'hunt', 'wood'].includes(meta.category) && meta.sell > 0) {
          totalSellValue += meta.sell * r.amount
        }
      }

      const sections = [
        formatSection('💰 *Ringkasan Harta*', [
          `👛 *Dompet:* ${formatGold(stats.player.gold)}`,
          `🏦 *Bank ATM:* ${formatGold(stats.player.bank)}`,
          `🏷️ *Nilai Material:* ${formatGold(totalSellValue)}`
        ]),
        formatSection('🧪 *Obat & Suplai*', groups.consumable),
        formatSection('📦 *Peti Harta (Crate)*', groups.crate),
        formatSection('⛏️ *Hasil Tambang*', groups.ore),
        formatSection('🐟 *Hasil Mancing*', groups.fish),
        formatSection('🍖 *Hasil Berburu*', groups.hunt),
        formatSection('🪵 *Hasil Kayu*', groups.wood)
      ].filter(Boolean)

      const emptyNote = rows.length === 0
        ? `\n\n_Tas kamu masih kosong melompong tuh! Sana kerja lewat \`.nambang\`, \`.mancing\`, atau \`.berburu\`, baka! 😤_`
        : ''

      const btn = new Button(client)
        .setTitle(`🎒 Isi Tas — ${stats.player.name}`)
        .setBody(sections.join('\n\n') + emptyNote)

      if (groups.fish.length > 0) btn.addReply('🐟 Jual Ikan', '.sell all fish', { icon: 'REVIEW' })
      if (groups.ore.length > 0) btn.addReply('⛏️ Jual Tambang', '.sell all ore', { icon: 'REVIEW' })
      if (groups.hunt.length > 0) btn.addReply('🍖 Jual Buruan', '.sell all hunt', { icon: 'REVIEW' })
      if (groups.crate.length > 0) btn.addReply('📦 Buka Crate', '.open', { icon: 'REVIEW' })
      btn.addReply('🧪 Heal & Makan', '.heal', { icon: 'REVIEW' })
      btn.addReply('🛒 Buka Toko', '.shop', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 3. CEK ALAT KERJA & EQUIPMENT (.alat / .equip / .tools)
    if (['alat', 'equip', 'tools'].includes(cmd)) {
      const stats = await ensurePlayer(m, client)
      if (!stats) return

      const { tools, bonusAtk, bonusDef, bonusHp } = stats
      const sections = []

      for (const [slotKey, slotMeta] of Object.entries(TOOL_SLOTS)) {
        const t = tools[slotKey]
        const tierMeta = TOOL_TIERS[t.tier] || TOOL_TIERS[1]
        const nextTier = TOOL_TIERS[t.tier + 1]

        let bonusInfo = ''
        if (slotKey === 'weapon') bonusInfo = `+${bonusAtk} ATK`
        else if (slotKey === 'armor') bonusInfo = `+${bonusDef} DEF, +${bonusHp} HP`
        else bonusInfo = `Hasil x${(tierMeta.gatherBonus * (1 + t.level * 0.08)).toFixed(2)}`

        let nextReqText = 'Tier Maksimal (Mythril)'
        if (nextTier) {
          const matStr = Object.entries(nextTier.upgradeCost.items)
            .map(([id, q]) => `${ITEMS[id]?.name || id} x${q}`)
            .join(', ')
          nextReqText = `${nextTier.name} (${formatGold(nextTier.upgradeCost.gold)} + ${matStr})`
        }

        sections.push(
          formatSection(`${slotMeta.emoji} *${slotMeta.name} — ${tierMeta.emoji} ${tierMeta.name} +${t.level}*`, [
            `*Efek:* ${bonusInfo}`,
            `*Ketahanan:* ${t.durability}/${t.max_dur}`,
            `*Upgrade:* ${nextReqText}`
          ])
        )
      }

      sections.push(
        formatSection('💡 *Perintah Blacksmith*', [
          `*.repair [slot/all]* — Perbaiki ketahanan alat`,
          `*.upgrade [slot]* — Naikkan Tier alat`,
          `*.tempa [slot]* — Enhance level (+1 s/d +10)`
        ])
      )

      const btn = new Button(client)
        .setTitle('🔨 Peralatan & Senjata')
        .setBody(sections.join('\n\n'))
        .addReply('🔧 Repair Semua', '.repair all', { icon: 'REVIEW' })
        .addReply('⚔️ Upgrade Senjata', '.upgrade weapon', { icon: 'REVIEW' })
        .addReply('🛡️ Upgrade Armor', '.upgrade armor', { icon: 'REVIEW' })
        .addReply('⛏️ Upgrade Pickaxe', '.upgrade pickaxe', { icon: 'REVIEW' })
        .addReply('🔥 Tempa Senjata', '.tempa weapon', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 4. KARTU PROFIL ADVENTURER (.profile / .me / .stat)
    const explicitTarget = await resolveRpgTarget(m, client, { args })
    let stats = getPlayerStats(explicitTarget || m.sender)

    if (!stats) {
      if (explicitTarget && explicitTarget !== m.sender) {
        return m.reply('Hmph! Member yang kamu tag belum terdaftar sebagai Adventurer tahu! 😤')
      }
      stats = await ensurePlayer(m, client)
      if (!stats) return
    }

    const { player, classInfo, mapInfo, tools, totalAtk, totalDef, totalMaxHp, critRate, bankCap, activePet } = stats
    const expNeed = expRequiredForLevel(player.level)
    const petMeta = activePet ? PETS[activePet.pet_id] : null
    const mapBadge = mapInfo ? `${mapInfo.emoji} ${mapInfo.name}` : '🏡 Desa Guild'

    const wTier = TOOL_TIERS[tools.weapon.tier]
    const aTier = TOOL_TIERS[tools.armor.tier]
    const pTier = TOOL_TIERS[tools.pickaxe.tier]
    const rTier = TOOL_TIERS[tools.fishingrod.tier]

    const caption =
      `H-hmph! Nih kartu statusmu, jangan sok kuat dulu sebelum levelmu tinggi ya! 😤✨\n\n` +
      formatSection(`👤 *${player.name}* (${classInfo.emoji} ${classInfo.name} Lv.${player.level}${player.rebirth > 0 ? ` • R${player.rebirth}` : ''})`, [
        `📍 *Lokasi Map:* ${mapBadge}`,
        `✨ *EXP:* ${player.exp}/${expNeed}`,
        `❤️ *HP:* ${player.hp}/${totalMaxHp}`,
        `⚡ *Stamina:* ${player.stamina}/${player.max_stamina}`,
        `⚔️ *ATK:* ${totalAtk} (+${stats.bonusAtk})  •  🛡️ *DEF:* ${totalDef} (+${stats.bonusDef})`,
        `💥 *Crit Rate:* ${critRate}%  •  🔥 *Skill:* ${classInfo.skill.name}`,
        `🐾 *Pet:* ${petMeta ? `${petMeta.emoji} ${petMeta.name} Lv.${activePet.level} (${activePet.hunger}%)` : '_Belum ada_'}`
      ]) +
      `\n\n` +
      formatSection('💰 *Keuangan & Equipment*', [
        `👛 *Dompet:* ${formatGold(player.gold)}`,
        `🏦 *Bank ATM:* ${formatGold(player.bank)} / ${formatGold(bankCap)}`,
        `⚔️ *Senjata:* ${wTier.name} +${tools.weapon.level} (${tools.weapon.durability}/${tools.weapon.max_dur})`,
        `🛡️ *Armor:* ${aTier.name} +${tools.armor.level} (${tools.armor.durability}/${tools.armor.max_dur})`,
        `⛏️ *Pickaxe:* ${pTier.name} +${tools.pickaxe.level}  •  🎣 *Rod:* ${rTier.name} +${tools.fishingrod.level}`
      ])

    const cardBuffer = await renderProfileCard(stats).catch(() => null)

    const btn = new Button(client)
      .setTitle('🪪 Kartu Profil Adventurer')
      .setBody(caption)
      .addReply('🗺️ Peta & Ekspedisi', '.map', { icon: 'REVIEW' })
      .addReply('🎒 Isi Tas', '.inv', { icon: 'REVIEW' })
      .addReply('📜 Misi Harian', '.quest', { icon: 'REVIEW' })
      .addReply('🧪 Heal', '.heal', { icon: 'REVIEW' })
      .addReply('🏰 Menu RPG', '.rpg', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    if (cardBuffer) {
      btn.setImage(cardBuffer)
    }

    return btn.send(m.chat, { quoted: m.raw })
  }
}

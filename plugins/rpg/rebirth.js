// plugins/rpg/rebirth.js

import { Button } from '../../lib/messageBuilder.js'
import { EVOLVED_CLASSES, ITEMS, getRebirthRequirement, formatGold } from '../../lib/rpg/catalog.js'
import { getItemCount, addItemsBatch, updatePlayer, getPlayerStats } from '../../db/rpg.js'
import { applyCommandFooter, ensurePlayer, formatSection } from '../../lib/rpg/combat.js'
import { renderProfileCard } from '../../lib/rpg/card.js'

export default {
  command: 'rebirth',
  alias: ['evolusi', 'ascend'],
  category: 'rpg',
  description: 'Evolusi Class Tier 2 & Rebirth untuk bonus stat serta multiplier Gold/EXP permanen',

  async execute(m, { client, args }) {
    const sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, client)
    if (!stats) return

    const { player, baseClassInfo } = stats
    const req = getRebirthRequirement(player.rebirth || 0)
    const evolved = EVOLVED_CLASSES[player.role]

    if (!evolved) {
      return m.reply('Data evolusi Class tidak ditemukan!')
    }

    const lvlOk = player.level >= req.minLevel
    const goldOk = player.gold >= req.goldCost
    const missingItems = []
    const itemLines = []
    const deductItems = {}

    for (const [itemId, need] of Object.entries(req.items)) {
      const meta = ITEMS[itemId]
      const owned = getItemCount(player.jid, itemId)
      const ok = owned >= need
      if (!ok) missingItems.push(`${meta?.emoji || ''} ${meta?.name || itemId} (${owned}/${need})`)
      else deductItems[itemId] = -need
      itemLines.push(`${ok ? '✅' : '❌'} *${meta?.emoji || ''} ${meta?.name || itemId}:* ${owned}/${need}`)
    }

    const canRebirth = lvlOk && goldOk && missingItems.length === 0

    // 1. EKSEKUSI REBIRTH (.rebirth confirm / .rebirth gas)
    if (['confirm', 'konfirmasi', 'gas'].includes(sub)) {
      if (!canRebirth) {
        return m.reply(
          `❌ *SYARAT REBIRTH BELUM TERPENUHI*\n\n` +
          `Jangan terburu-buru dulu, baka! Penuhi dulu semua syarat di *.rebirth* ya! 😤\n` +
          (!lvlOk ? `> ◦ 🎯 Butuh minimal *Lv.${req.minLevel}* (sekarang Lv.${player.level})\n` : '') +
          (!goldOk ? `> ◦ 🪙 Butuh *${formatGold(req.goldCost)}* di dompet (sekarang ${formatGold(player.gold)})\n` : '') +
          (missingItems.length > 0 ? `> ◦ 📦 Kurang material: ${missingItems.join(', ')}` : '')
        )
      }

      if (Object.keys(deductItems).length > 0) {
        addItemsBatch(player.jid, deductItems)
      }

      const newRebirth = req.nextRebirth
      const base = baseClassInfo.base
      const newMaxHpWithMult = Math.round(base.hp * (1 + newRebirth * 0.12))

      updatePlayer(player.jid, {
        rebirth: newRebirth,
        level: 1,
        exp: 0,
        hp: newMaxHpWithMult,
        max_hp: base.hp,
        stamina: base.stamina,
        max_stamina: base.stamina,
        atk: base.atk,
        def: base.def,
        crit: base.crit,
        gold: player.gold - req.goldCost
      })

      const newStats = getPlayerStats(player.jid)
      const cardBuffer = await renderProfileCard(newStats).catch(() => null)

      const btn = new Button(client)
        .setTitle(`🌟 Rebirth x${newRebirth} Berhasil`)
        .setBody(
          `Luar biasa, *${player.name}*! Kamu resmi berevolusi menjadi *${evolved.emoji} ${evolved.name}* (*Rebirth x${newRebirth}*)! 😤✨\n\n` +
          formatSection('⚡ *Kekuatan Baru Terbuka*', [
            `🎭 *Class Evolusi:* ${evolved.emoji} ${evolved.name} (${evolved.title})`,
            `🔥 *Skill Baru:* ${evolved.skill.name} — ${evolved.skill.desc}`,
            `📈 *Bonus Stat Permanen:* +${newRebirth * 12}% HP, ATK, DEF`,
            `💰 *Bonus Ekonomi Permanen:* +${newRebirth * 15}% Gold & EXP`,
            `🎒 *Aset Dijamin Aman:* Alat, Tas, Pet, & Bank ATM utuh 100%!`
          ])
        )
        .addReply('🪪 Kartu Profil', '.profile', { icon: 'REVIEW' })
        .addReply('🏰 Dungeon Lantai 1', '.dungeon start 1', { icon: 'REVIEW' })
        .addReply('⛏️ Nambang', '.nambang', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      if (cardBuffer) btn.setImage(cardBuffer)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 2. DASHBOARD REBIRTH & EVOLUSI CLASS (.rebirth / .evolusi)
    const btn = new Button(client)
      .setTitle(`🌟 Rebirth & Evolusi (Ke-${req.nextRebirth})`)
      .setBody(
        `Sudah kuat dan siap lahir kembali dengan kekuatan baru, *${player.name}*? 😤🔥\n\n` +
        formatSection('🎭 *Preview Evolusi*', [
          `*Class Asal:* ${baseClassInfo.emoji} ${baseClassInfo.name} ➔ *${evolved.emoji} ${evolved.name}*`,
          `*Skill Upgrade:* ${evolved.skill.name} — ${evolved.skill.desc}`,
          `*Bonus Rebirth x${req.nextRebirth}:* +${req.nextRebirth * 12}% Base Stat • +${req.nextRebirth * 15}% Gold & EXP`
        ]) +
        `\n\n` +
        formatSection('📋 *Syarat Ritual*', [
          `${lvlOk ? '✅' : '❌'} *Level:* Lv.${player.level} / ${req.minLevel}`,
          `${goldOk ? '✅' : '❌'} *Biaya Dompet:* ${formatGold(player.gold)} / ${formatGold(req.goldCost)}`,
          ...itemLines,
          `⚠️ _Level akan kembali ke Lv.1 (Alat, Tas, Pet, & Bank tetap utuh)_`
        ])
      )

    if (canRebirth) {
      btn.addReply(`🌟 Konfirmasi Rebirth`, '.rebirth confirm', { icon: 'REVIEW' })
    }
    btn.addReply('🏰 Cari EXP Dungeon', '.dungeon', { icon: 'REVIEW' })
    btn.addReply('🪪 Cek Profil', '.profile', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

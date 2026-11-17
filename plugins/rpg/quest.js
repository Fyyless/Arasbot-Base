// plugins/rpg/quest.js

import { Button } from '../../lib/messageBuilder.js'
import { ITEMS, DAILY_QUEST_GRAND_BONUS, formatGold } from '../../lib/rpg/catalog.js'
import { getDailyQuests, claimCompletedQuests } from '../../db/rpg.js'
import { applyCommandFooter, ensurePlayer, formatSection, formatLevelUpBanner } from '../../lib/rpg/combat.js'

function progressBar(curr, max) {
  const ratio = Math.max(0, Math.min(1, curr / Math.max(1, max)))
  const filled = Math.round(ratio * 6)
  return `${'█'.repeat(filled)}${'░'.repeat(6 - filled)}`
}

export default {
  command: 'quest',
  alias: ['misi', 'dailyquest'],
  category: 'rpg',
  description: 'Misi Harian (Daily Quest) dengan bonus Gold, EXP, dan Crate',

  async execute(m, { client, args }) {
    const sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, client)
    if (!stats) return

    const { player } = stats

    // 1. KLAIM HADIAH MISI (.quest claim / .quest klaim)
    if (['claim', 'klaim', 'ambil'].includes(sub)) {
      const res = claimCompletedQuests(player.jid)
      if (!res || (res.claimedQuests.length === 0 && !res.grandBonusAwarded)) {
        return m.reply('Belum ada misi yang siap diklaim saat ini! Selesaikan dulu misinya lewat *.quest* ya! 😤')
      }

      const claimedLines = res.claimedQuests.map((q) => `✅ *${q.title}* (+${formatGold(q.gold)}, +${q.exp} EXP)`)
      const bonusCrate = ITEMS[DAILY_QUEST_GRAND_BONUS.item]
      if (res.grandBonusAwarded) {
        claimedLines.push(
          `🎁 *Bonus 3/3 Komplit:* +${formatGold(DAILY_QUEST_GRAND_BONUS.gold)}, +${DAILY_QUEST_GRAND_BONUS.exp} EXP, & ${DAILY_QUEST_GRAND_BONUS.qty}x ${bonusCrate.emoji} ${bonusCrate.name}`
        )
      }

      const btn = new Button(client)
        .setTitle('🎁 Hadiah Misi Harian Diklaim')
        .setBody(
          `Kerja bagus, *${player.name}*! Nih hadiah misi harianmu hari ini! 😤✨\n\n` +
          formatSection('📜 *Rincian Klaim*', [
            ...claimedLines,
            `🪙 *Total Gold:* +${formatGold(res.totalGold)}`,
            `✨ *Total EXP:* +${res.totalExp} EXP`
          ]) +
          formatLevelUpBanner(res.lvRes)
        )
        .addReply('📜 Lihat Misi', '.quest', { icon: 'REVIEW' })
        .addReply('📦 Buka Crate', '.open', { icon: 'REVIEW' })
        .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 2. DASHBOARD MISI HARIAN (.quest / .misi)
    const state = getDailyQuests(player.jid)
    const readyCount = state.quests.filter((q) => q.progress >= q.target && !q.claimed).length
    const doneCount = state.quests.filter((q) => q.progress >= q.target).length

    const questLines = state.quests.map((q, idx) => {
      const statusIcon = q.claimed ? '☑️' : q.progress >= q.target ? '✅' : '⏳'
      const statusText = q.claimed ? 'Diklaim' : q.progress >= q.target ? 'Siap Klaim!' : `${q.progress}/${q.target}`
      return (
        `${idx + 1}. ${statusIcon} *${q.title}* — *${statusText}*\n` +
        `    [${progressBar(q.progress, q.target)}] ${q.desc} (+${formatGold(q.gold)}, +${q.exp} EXP)`
      )
    })

    const crateMeta = ITEMS[DAILY_QUEST_GRAND_BONUS.item]
    const btn = new Button(client)
      .setTitle('📜 Misi Harian Guild')
      .setBody(
        `Tanggal Reset: *${state.dateKey} (00:00 WIB)* • Progres: *${doneCount}/3*\n\n` +
        formatSection('🎯 *Daftar Misi Hari Ini*', questLines) +
        `\n\n` +
        formatSection('🎁 *Bonus Komplit 3/3*', [
          `🪙 *Hadiah:* +${formatGold(DAILY_QUEST_GRAND_BONUS.gold)}, +${DAILY_QUEST_GRAND_BONUS.exp} EXP, & ${DAILY_QUEST_GRAND_BONUS.qty}x ${crateMeta.emoji} ${crateMeta.name}`,
          `📌 *Status:* ${state.bonusClaimed ? '☑️ Sudah Diklaim' : doneCount === 3 ? '✅ Siap Diklaim!' : `Selesaikan ${3 - doneCount} misi lagi`}`
        ])
      )

    if (readyCount > 0 || (doneCount === 3 && !state.bonusClaimed)) {
      btn.addReply('🎁 Klaim Semua Hadiah', '.quest claim', { icon: 'REVIEW' })
    }

    for (const q of state.quests) {
      if (q.progress < q.target && btn._buttons.length < 4) {
        btn.addReply(`▶️ ${q.title.split(' ')[0]}`, q.cmd, { icon: 'REVIEW' })
      }
    }
    btn.addReply('🏰 Menu RPG', '.rpg', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

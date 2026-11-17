// plugins/rpg/pvp.js

import { Button } from '../../lib/messageBuilder.js'
import { CLASSES, formatGold } from '../../lib/rpg/catalog.js'
import {
  getPlayerStats,
  updatePlayer,
  addGoldAndExp,
  getLeaderboard
} from '../../db/rpg.js'
import {
  applyCommandFooter,
  activeDuels,
  ensurePlayer,
  calculatePlayerHit,
  formatSection,
  resolveRpgTarget,
  sendPrivateButton
} from '../../lib/rpg/combat.js'

export default {
  command: 'duel',
  alias: ['pvp', 'toprpg', 'leaderboard', 'top'],
  category: 'rpg',
  description: 'Arena Duel PvP Taruhan Antar Member & Papan Peringkat (Leaderboard) RPG',

  async execute(m, { client, args }) {
    const cmd = m.command
    const sub = (args[0] || '').toLowerCase()

    // 1. LEADERBOARD / TOP ADVENTURER (.toprpg / .leaderboard / .top)
    if (['toprpg', 'leaderboard', 'top'].includes(cmd)) {
      const mode = ['level', 'combat', 'wealth'].includes(sub) ? sub : 'wealth'
      const rows = getLeaderboard(mode, 10)

      if (rows.length === 0) {
        return m.reply('Belum ada Adventurer yang terdaftar di papan peringkat! Ketik *.daftar* buat jadi yang pertama! 🏆')
      }

      const titleMap = {
        wealth: '💰 Top 10 Adventurer Terkaya',
        level: '🏅 Top 10 Level Tertinggi',
        combat: '⚔️ Top 10 Petarung Terkuat'
      }

      const mentions = []
      const rankRows = rows.map((r, idx) => {
        mentions.push(r.jid)
        const cls = CLASSES[r.role] || CLASSES.warrior
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`
        return `${medal} *${r.name}* (@${r.jid.split('@')[0]}) — ${cls.emoji}${r.rebirth > 0 ? ` R${r.rebirth}` : ''} Lv.${r.level} • ${formatGold(r.wealth)} • 🏆 ${r.wins + r.dungeon_clears}`
      })

      const btn = new Button(client)
        .setTitle(titleMap[mode])
        .setBody(
          `Hmph, lihat tuh peringkat para Adventurer di Guild! Kamu di posisi ke berapa nih? 😤🏆\n\n` +
          formatSection('📊 *Papan Peringkat*', rankRows)
        )
        .addReply('💰 Top Terkaya', '.toprpg wealth', { icon: 'REVIEW' })
        .addReply('🏅 Top Level', '.toprpg level', { icon: 'REVIEW' })
        .addReply('⚔️ Top Petarung', '.toprpg combat', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      btn.setContextInfo({ mentionedJid: mentions })
      return btn.send(m.chat, {
        quoted: m.raw,
        mentions,
        contextInfo: { mentionedJid: mentions }
      })
    }

    // 2. ARENA DUEL PVP (.duel / .pvp)
    if (!m.isGroup) {
      return m.reply('Dasar nggak jelas! Arena Duel PvP cuma bisa dipakai di dalam Grup! 😤')
    }

    const stats = await ensurePlayer(m, client, { checkJail: true })
    if (!stats) return

    // A. Tolak Tantangan Duel (.duel reject / .duel tolak)
    if (['reject', 'tolak'].includes(sub)) {
      const challengeKey = activeDuels.has(stats.player.jid) ? stats.player.jid : m.sender
      const challenge = activeDuels.get(challengeKey)
      if (!challenge) {
        return m.reply('Nggak ada tantangan duel yang sedang menunggumu tahu! 😒')
      }
      activeDuels.delete(challengeKey)
      return m.reply(
        `🏳️ @${stats.player.jid.split('@')[0]} menolak tantangan duel dari @${challenge.challengerJid.split('@')[0]}!`,
        { mentions: [stats.player.jid, challenge.challengerJid] }
      )
    }

    // B. Terima Tantangan Duel (.duel accept / .duel terima)
    if (['accept', 'terima'].includes(sub)) {
      const challengeKey = activeDuels.has(stats.player.jid) ? stats.player.jid : m.sender
      const challenge = activeDuels.get(challengeKey)
      if (!challenge || Date.now() > challenge.expiresAt) {
        activeDuels.delete(challengeKey)
        return m.reply('Tantangan duel udah kedaluwarsa atau nggak ditemukan! 😤')
      }

      activeDuels.delete(challengeKey)

      const p1Stats = getPlayerStats(challenge.challengerJid)
      const p2Stats = getPlayerStats(challenge.targetJid)

      if (!p1Stats || !p2Stats) {
        return m.reply('Data salah satu petarung tidak ditemukan!')
      }

      const bet = challenge.bet
      if (p1Stats.player.gold < bet || p2Stats.player.gold < bet) {
        return m.reply(`Duel dibatalkan karena salah satu petarung nggak punya cukup Gold buat taruhan *${formatGold(bet)}*! 💸`)
      }

      let hp1 = p1Stats.totalMaxHp
      let hp2 = p2Stats.totalMaxHp
      const roundsLog = []

      for (let round = 1; round <= 5; round++) {
        const useSkill1 = round === 2 || round === 4
        const hit1 = calculatePlayerHit(p1Stats, { useSkill: useSkill1, enemyDef: p2Stats.totalDef })
        hp2 = Math.max(0, hp2 - hit1.totalDmg)

        roundsLog.push(
          `*Ronde ${round}:* *${p1Stats.player.name}* (${hit1.skillName}) ➔ *-${hit1.totalDmg} HP*`
        )
        if (hp2 <= 0) break

        const useSkill2 = round === 2 || round === 4
        const hit2 = calculatePlayerHit(p2Stats, { useSkill: useSkill2, enemyDef: p1Stats.totalDef })
        hp1 = Math.max(0, hp1 - hit2.totalDmg)

        roundsLog.push(
          `*Balasan:* *${p2Stats.player.name}* (${hit2.skillName}) ➔ *-${hit2.totalDmg} HP*`
        )
        if (hp1 <= 0) break
      }

      const p1Wins = hp1 >= hp2
      const winnerStats = p1Wins ? p1Stats : p2Stats
      const loserStats = p1Wins ? p2Stats : p1Stats

      updatePlayer(winnerStats.player.jid, {
        gold: winnerStats.player.gold + bet,
        wins: (winnerStats.player.wins || 0) + 1
      })
      updatePlayer(loserStats.player.jid, {
        gold: Math.max(0, loserStats.player.gold - bet)
      })
      addGoldAndExp(winnerStats.player.jid, 0, 120)

      const body =
        `⚔️ *HASIL DUEL ARENA*\n\n` +
        `🔴 *${p1Stats.player.name}* vs 🔵 *${p2Stats.player.name}* (Taruhan: *${formatGold(bet)}*)\n\n` +
        formatSection('📜 *Jalannya Pertarungan*', roundsLog.slice(0, 6)) +
        `\n\n` +
        formatSection('🏆 *Pemenang Duel*', [
          `👑 *Juara:* @${winnerStats.player.jid.split('@')[0]} (${winnerStats.player.name})`,
          `🪙 *Hadiah:* +${formatGold(bet)}`,
          `✨ *Bonus:* +120 EXP`
        ])

      return m.reply(body, {
        mentions: [p1Stats.player.jid, p2Stats.player.jid]
      })
    }

    // C. Kirim Tantangan Duel (.duel @tag [taruhan])
    const targetJid = await resolveRpgTarget(m, client, { args })
    if (!targetJid) {
      return m.reply(
        `⚔️ *ARENA DUEL PVP*\n\n` +
        `Tag atau reply member yang mau kamu tantang duel! Contoh: *.duel @member 1000* 😤`
      )
    }

    if (targetJid === stats.player.jid || targetJid === m.sender) {
      return m.reply('B-Baka! Masa mau duel lawan diri sendiri?! 😤💢')
    }

    const targetStats = getPlayerStats(targetJid)
    if (!targetStats) {
      return m.reply('Member yang kamu tantang belum terdaftar sebagai Adventurer tahu!')
    }

    const canonicalTarget = targetStats.player.jid
    const numArg = args.find((a) => !a.startsWith('@') && /^\d+$/.test(a) && a.length < 10)
    const bet = Math.max(200, Math.min(50000, parseInt(numArg || '500', 10) || 500))

    if (stats.player.gold < bet) {
      return m.reply(`Uang di dompetmu kurang buat taruhan *${formatGold(bet)}*, baka!`)
    }
    if (targetStats.player.gold < bet) {
      return m.reply(`Dompet *${targetStats.player.name}* nggak cukup buat meladeni taruhan *${formatGold(bet)}*!`)
    }

    activeDuels.set(canonicalTarget, {
      challengerJid: stats.player.jid,
      targetJid: canonicalTarget,
      bet,
      chatJid: m.chat,
      expiresAt: Date.now() + 2 * 60 * 1000
    })

    const btn = new Button(client)
      .setTitle('⚔️ Tantangan Duel Arena')
      .setBody(
        `Wah ada yang ngajak ribut nih! Berani terima nggak, @${canonicalTarget.split('@')[0]}?! 😤🔥\n\n` +
        formatSection('🥊 *Detail Tantangan*', [
          `🔴 *Penantang:* @${stats.player.jid.split('@')[0]} (${stats.classInfo.emoji} Lv.${stats.player.level})`,
          `🔵 *Target:* @${canonicalTarget.split('@')[0]} (${targetStats.classInfo.emoji} Lv.${targetStats.player.level})`,
          `🪙 *Taruhan:* ${formatGold(bet)}`,
          `⏳ *Batas Waktu:* 2 Menit`
        ])
      )
      .addReply('⚔️ Terima Duel', '.duel accept', { icon: 'REVIEW' })
      .addReply('🏳️ Tolak Duel', '.duel reject', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return sendPrivateButton(btn, m, client, [stats.player.jid, canonicalTarget], {
      mentions: [stats.player.jid, canonicalTarget],
      contextInfo: { mentionedJid: [stats.player.jid, canonicalTarget] },
      publicIntro: `⚔️ @${stats.player.jid.split('@')[0]} mengirim tantangan *Duel PvP (${formatGold(bet)})* kepada @${canonicalTarget.split('@')[0]}! _(Undangan dikirim privat 🔒)_`,
      publicMentions: [stats.player.jid, canonicalTarget]
    })
  }
}

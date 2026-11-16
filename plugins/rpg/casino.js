// plugins/rpg/casino.js

import { Button } from '../../lib/messageBuilder.js'
import { formatGold } from '../../lib/rpg/catalog.js'
import {
  getPlayer,
  getPlayerStats,
  updatePlayer,
  checkRpgCooldown,
  setRpgCooldown,
  advanceQuestProgress
} from '../../db/rpg.js'
import {
  applyCommandFooter,
  activeCoinflips,
  activeDiceDuels,
  activeBlackjacks,
  ensurePlayer,
  randomInt,
  formatSection,
  formatQuestNotice,
  sendActionNotice,
  resolveRpgTarget
} from '../../lib/rpg/combat.js'

const SLOT_COOLDOWN = 15 * 1000 // Cooldown khusus mesin slot: 15 detik
const MINI_GAME_COOLDOWN = 8 * 1000
const MIN_BET = 100
const MAX_BET = 50000

const SLOT_SYMBOLS = [
  { icon: '🪙', weight: 28, mult: 4.5, name: 'Triple Koin' },
  { icon: '⚔️', weight: 19, mult: 7.0, name: 'Triple Pedang' },
  { icon: '💎', weight: 13, mult: 12, name: 'Triple Berlian' },
  { icon: '🐉', weight: 7, mult: 22, name: 'Jackpot Naga' },
  { icon: '7️⃣', weight: 3, mult: 50, name: 'MEGA JACKPOT 777' },
  { icon: '💣', weight: 19, mult: 0, name: 'Bom' },
  { icon: '💀', weight: 11, mult: 0, name: 'Tengkorak' }
]
const TOTAL_SLOT_WEIGHT = SLOT_SYMBOLS.reduce((acc, s) => acc + s.weight, 0)
const SLOT_SYMBOL_MAP = Object.fromEntries(SLOT_SYMBOLS.map((s) => [s.icon, s]))

const SLOT_LINES = [
  { label: 'Baris Atas', coords: [[0, 0], [0, 1], [0, 2]] },
  { label: 'Baris Tengah', coords: [[1, 0], [1, 1], [1, 2]] },
  { label: 'Baris Bawah', coords: [[2, 0], [2, 1], [2, 2]] },
  { label: 'Diagonal ↘', coords: [[0, 0], [1, 1], [2, 2]] },
  { label: 'Diagonal ↗', coords: [[2, 0], [1, 1], [0, 2]] }
]

function rollSlotSymbol() {
  let roll = Math.random() * TOTAL_SLOT_WEIGHT
  for (const sym of SLOT_SYMBOLS) {
    roll -= sym.weight
    if (roll <= 0) return sym.icon
  }
  return SLOT_SYMBOLS[0].icon
}

function evaluateSlot3x3(grid) {
  let totalMult = 0
  const hitNotes = []

  for (const line of SLOT_LINES) {
    const [a, b, c] = line.coords.map(([r, col]) => grid[r][col])
    const sym = SLOT_SYMBOL_MAP[a]
    if (a === b && b === c && sym && sym.mult > 0) {
      totalMult += sym.mult
      hitNotes.push(`${a} ${line.label} (${sym.mult}x)`)
    }
  }

  if (totalMult > 0) {
    return {
      mult: totalMult,
      label: hitNotes.length > 1
        ? `🔥 COMBO ${hitNotes.length} GARIS (${totalMult.toFixed(1).replace('.0', '')}x)!`
        : `🎉 ${hitNotes[0]}!`
    }
  }

  const badCount = grid[1].filter((x) => x === '💀' || x === '💣').length
  if (badCount >= 2) {
    return { mult: 0, label: '💣 Kena jebakan bom & tengkorak! Zonk!' }
  }

  return { mult: 0, label: '💨 Zonk! Belum tembus 3 simbol segaris.' }
}

function parseBet(args = [], fallback = 200) {
  const numArg = args.find((a) => !a.startsWith('@') && /^\d+$/.test(a) && a.length < 10)
  if (!numArg) return fallback
  return Math.max(MIN_BET, Math.min(MAX_BET, parseInt(numArg, 10) || fallback))
}

function createDeck() {
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
  const suits = ['♠️', '♥️', '♦️', '♣️']
  const deck = []
  for (const suit of suits) {
    for (const rank of ranks) {
      deck.push({ rank, suit, label: `${rank}${suit}` })
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return deck
}

function handValue(hand) {
  let total = 0
  let aces = 0
  for (const card of hand) {
    if (card.rank === 'A') {
      total += 11
      aces += 1
    } else if (['K', 'Q', 'J'].includes(card.rank)) {
      total += 10
    } else {
      total += Number(card.rank)
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10
    aces -= 1
  }
  return total
}

function formatHand(hand) {
  return hand.map((c) => `[${c.label}]`).join(' ')
}

export default {
  command: 'casino',
  alias: ['judi', 'slot', 'slots', 'coinflip', 'cf', 'dadu', 'dice', 'bj', 'blackjack'],
  category: 'rpg',
  description: 'Kasino Guild & Mini-Game Taruhan Cepat (Slot 15s CD, Coinflip, Dadu, Blackjack)',

  async execute(m, { sock, args }) {
    const cmd = m.command
    const sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, sock, { checkJail: true })
    if (!stats) return

    const { player } = stats

    // 1. MESIN SLOT (.slot / .slots / .judi)
    if (['slot', 'slots', 'judi'].includes(cmd)) {
      const bet = parseBet(args, 200)

      const cd = checkRpgCooldown(player.jid, 'casino_slot', SLOT_COOLDOWN)
      if (cd.onCooldown) {
        return sendActionNotice(m, sock, {
          title: '⏳ Mesin Slot Cooldown',
          text: `Mesin slot lagi dipanasi ulang! Tunggu *${cd.remainingText}* lagi sebelum spin lagi ya! 😤🎰`,
          cmd: `.slot ${bet}`,
          buttons: [
            { label: '🎰 Spin Lagi', id: `.slot ${bet}` },
            { label: '🪙 Coinflip', id: `.cf head ${bet}` },
            { label: '🎲 Adu Dadu', id: `.dadu ${bet}` }
          ]
        })
      }

      if (player.gold < bet) {
        return m.reply(`Dompetmu kurang buat pasang taruhan *${formatGold(bet)}*! Dompet: *${formatGold(player.gold)}*.`)
      }

      setRpgCooldown(player.jid, 'casino_slot')
      const grid = [
        [rollSlotSymbol(), rollSlotSymbol(), rollSlotSymbol()],
        [rollSlotSymbol(), rollSlotSymbol(), rollSlotSymbol()],
        [rollSlotSymbol(), rollSlotSymbol(), rollSlotSymbol()]
      ]
      const outcome = evaluateSlot3x3(grid)
      const payout = Math.floor(bet * outcome.mult)
      const net = payout - bet
      const updated = updatePlayer(player.jid, { gold: Math.max(0, player.gold + net) })
      const completed = advanceQuestProgress(player.jid, 'gamble', 1)

      const slotDisplay =
        `▫️   ${grid[0].join('   ')}   ▫️\n` +
        `▶️   ${grid[1].join('   ')}   ◀️\n` +
        `▫️   ${grid[2].join('   ')}   ▫️`

      const nextBet = Math.min(MAX_BET, bet * 2)
      const btn = new Button(sock)
        .setTitle('🎰 Mesin Slot 3x3')
        .setBody(
          `${slotDisplay}\n\n` +
          `📢 *Hasil:* ${outcome.label}\n\n` +
          formatSection('💰 *Rincian Taruhan*', [
            `🪙 *Taruhan:* ${formatGold(bet)}`,
            `📊 *Profit / Rugi:* ${net >= 0 ? `+${formatGold(net)}` : `-${formatGold(Math.abs(net))}`}`,
            `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
          ]) +
          formatQuestNotice(completed)
        )
        .addReply(`🎰 Spin ${bet}`, `.slot ${bet}`, { icon: 'REVIEW' })
        .addReply(`🔥 Naikkan (${nextBet})`, `.slot ${nextBet}`, { icon: 'REVIEW' })
        .addReply('🪙 Coinflip', `.cf head ${bet}`, { icon: 'REVIEW' })
        .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
      applyCommandFooter(btn)

      return btn.send(m.chat, { quoted: m.raw })
    }

    // 2. COINFLIP SOLO & PVP (.coinflip / .cf)
    if (['coinflip', 'cf'].includes(cmd)) {
      if (['reject', 'tolak'].includes(sub)) {
        const key = activeCoinflips.has(player.jid) ? player.jid : m.sender
        const ch = activeCoinflips.get(key)
        if (!ch) return m.reply('Nggak ada tantangan Coinflip yang menunggumu tahu! 😒')
        activeCoinflips.delete(key)
        return m.reply(
          `🏳️ @${player.jid.split('@')[0]} menolak tantangan Coinflip dari @${ch.challengerJid.split('@')[0]}!`,
          { mentions: [player.jid, ch.challengerJid] }
        )
      }

      if (['accept', 'terima'].includes(sub)) {
        const key = activeCoinflips.has(player.jid) ? player.jid : m.sender
        const ch = activeCoinflips.get(key)
        if (!ch || Date.now() > ch.expiresAt) {
          activeCoinflips.delete(key)
          return m.reply('Tantangan Coinflip sudah kedaluwarsa atau tidak ditemukan! 😤')
        }
        activeCoinflips.delete(key)

        const p1 = getPlayer(ch.challengerJid)
        const p2 = getPlayer(ch.targetJid)
        if (!p1 || !p2) return m.reply('Data salah satu pemain tidak ditemukan!')
        if (p1.gold < ch.bet || p2.gold < ch.bet) {
          return m.reply(`Taruhan dibatalkan karena salah satu dompet tidak cukup buat *${formatGold(ch.bet)}*! 💸`)
        }

        const resultSide = Math.random() < 0.5 ? 'head' : 'tail'
        const p1Wins = resultSide === ch.challengerSide
        const winner = p1Wins ? p1 : p2
        const loser = p1Wins ? p2 : p1

        updatePlayer(winner.jid, { gold: winner.gold + ch.bet })
        updatePlayer(loser.jid, { gold: Math.max(0, loser.gold - ch.bet) })
        advanceQuestProgress(p1.jid, 'gamble', 1)
        advanceQuestProgress(p2.jid, 'gamble', 1)

        return m.reply(
          `🪙 *HASIL DUEL COINFLIP*\n\n` +
          `Koin dilempar... dan mendarat di sisi *${resultSide === 'head' ? '👑 HEAD (Gambar)' : '🦅 TAIL (Angka)'}*!\n\n` +
          formatSection('🏆 *Rekap Taruhan*', [
            `👑 *Pemenang:* @${winner.jid.split('@')[0]} (+${formatGold(ch.bet)})`,
            `💸 *Kalah:* @${loser.jid.split('@')[0]} (-${formatGold(ch.bet)})`
          ]),
          { mentions: [winner.jid, loser.jid] }
        )
      }

      const explicitTarget = await resolveRpgTarget(m, sock, { args })
      if (explicitTarget) {
        if (!m.isGroup) return m.reply('Coinflip PvP antar member cuma bisa di dalam Grup ya!')
        if (explicitTarget === player.jid || explicitTarget === m.sender) {
          return m.reply('B-Baka! Mana bisa taruhan Coinflip lawan diri sendiri?! 😤')
        }
        const targetPlayer = getPlayer(explicitTarget)
        if (!targetPlayer) return m.reply('Member yang kamu tag belum terdaftar sebagai Adventurer tahu!')

        const bet = parseBet(args, 500)
        if (player.gold < bet) return m.reply(`Dompetmu kurang buat taruhan *${formatGold(bet)}*!`)
        if (targetPlayer.gold < bet) return m.reply(`Dompet *${targetPlayer.name}* belum cukup buat taruhan *${formatGold(bet)}*!`)

        const pickArg = args.find((a) => ['head', 'heads', 'gambar', 'h', 'tail', 'tails', 'angka', 't'].includes(a.toLowerCase()))
        const challengerSide = pickArg && ['tail', 'tails', 'angka', 't'].includes(pickArg.toLowerCase()) ? 'tail' : 'head'
        const targetSide = challengerSide === 'head' ? 'tail' : 'head'

        activeCoinflips.set(targetPlayer.jid, {
          challengerJid: player.jid,
          targetJid: targetPlayer.jid,
          challengerSide,
          bet,
          expiresAt: Date.now() + 2 * 60 * 1000
        })

        const btn = new Button(sock)
          .setTitle('🪙 Tantangan Coinflip PvP')
          .setBody(
            `@${targetPlayer.jid.split('@')[0]}, berani adu hoki lempar koin lawan @${player.jid.split('@')[0]}?! 😤🪙\n\n` +
            formatSection('🎲 *Detail Taruhan*', [
              `🔴 *Penantang:* ${player.name} (${challengerSide.toUpperCase()})`,
              `🔵 *Target:* ${targetPlayer.name} (${targetSide.toUpperCase()})`,
              `🪙 *Taruhan:* ${formatGold(bet)}`,
              `⏳ *Batas Waktu:* 2 Menit`
            ])
          )
          .addReply('🪙 Terima Coinflip', '.cf accept', { icon: 'REVIEW' })
          .addReply('🏳️ Tolak', '.cf reject', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, {
          quoted: m.raw,
          contextInfo: { mentionedJid: [player.jid, targetPlayer.jid] }
        })
      }

      // Solo Coinflip vs Bandar
      const sideMap = { head: 'head', heads: 'head', gambar: 'head', h: 'head', tail: 'tail', tails: 'tail', angka: 'tail', t: 'tail' }
      const chosenSide = sideMap[sub] || sideMap[(args[1] || '').toLowerCase()]
      if (!chosenSide && !/^\d+$/.test(sub)) {
        const btn = new Button(sock)
          .setTitle('🪙 Coinflip Guild')
          .setBody(
            `Pilih sisi koin buat main lawan Bot, atau tag teman untuk duel cepat!\n\n` +
            formatSection('📜 *Cara Bermain*', [
              `\`.cf head [bet]\` — Lawan Bandar`,
              `\`.cf tail [bet]\` — Lawan Bandar`,
              `\`.cf @member [bet]\` — Tantang member di Grup`
            ])
          )
          .addReply('👑 Head (200)', '.cf head 200', { icon: 'REVIEW' })
          .addReply('🦅 Tail (200)', '.cf tail 200', { icon: 'REVIEW' })
          .addReply('🎰 Mesin Slot', '.slot 200', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const bet = parseBet(args, 200)
      const pick = chosenSide || 'head'
      const cd = checkRpgCooldown(player.jid, 'casino_cf', MINI_GAME_COOLDOWN)
      if (cd.onCooldown) {
        return sendActionNotice(m, sock, {
          title: '⏳ Coinflip Cooldown',
          text: `Koin masih berputar! Tunggu *${cd.remainingText}* lagi ya!`,
          cmd: `.cf ${pick} ${bet}`,
          buttons: [
            { label: `🪙 Ulang (.cf ${pick})`, id: `.cf ${pick} ${bet}` },
            { label: '🎲 Adu Dadu', id: `.dadu ${bet}` }
          ]
        })
      }

      if (player.gold < bet) return m.reply(`Dompetmu kurang buat pasang *${formatGold(bet)}*!`)

      setRpgCooldown(player.jid, 'casino_cf')
      const landed = Math.random() < 0.48 ? pick : (pick === 'head' ? 'tail' : 'head')
      const win = landed === pick
      const updated = updatePlayer(player.jid, { gold: Math.max(0, player.gold + (win ? bet : -bet)) })
      const completed = advanceQuestProgress(player.jid, 'gamble', 1)

      const btn = new Button(sock)
        .setTitle('🪙 Hasil Coinflip')
        .setBody(
          `Kamu memilih *${pick.toUpperCase()}* ➔ Koin mendarat di *${landed.toUpperCase()}*!\n\n` +
          formatSection(win ? '🎉 *Kamu Menang!*' : '💨 *Kamu Kalah!*', [
            `🪙 *Taruhan:* ${formatGold(bet)}`,
            `📊 *Hasil:* ${win ? `+${formatGold(bet)}` : `-${formatGold(bet)}`}`,
            `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
          ]) +
          formatQuestNotice(completed)
        )
        .addReply('👑 Head Lagi', `.cf head ${bet}`, { icon: 'REVIEW' })
        .addReply('🦅 Tail Lagi', `.cf tail ${bet}`, { icon: 'REVIEW' })
        .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 3. ADU DADU SOLO & PVP (.dadu / .dice)
    if (['dadu', 'dice'].includes(cmd)) {
      if (['reject', 'tolak'].includes(sub)) {
        const key = activeDiceDuels.has(player.jid) ? player.jid : m.sender
        const ch = activeDiceDuels.get(key)
        if (!ch) return m.reply('Nggak ada tantangan Adu Dadu yang menunggumu tahu! 😒')
        activeDiceDuels.delete(key)
        return m.reply(
          `🏳️ @${player.jid.split('@')[0]} menolak tantangan Adu Dadu dari @${ch.challengerJid.split('@')[0]}!`,
          { mentions: [player.jid, ch.challengerJid] }
        )
      }

      if (['accept', 'terima'].includes(sub)) {
        const key = activeDiceDuels.has(player.jid) ? player.jid : m.sender
        const ch = activeDiceDuels.get(key)
        if (!ch || Date.now() > ch.expiresAt) {
          activeDiceDuels.delete(key)
          return m.reply('Tantangan Adu Dadu sudah kedaluwarsa atau tidak ditemukan! 😤')
        }
        activeDiceDuels.delete(key)

        const p1 = getPlayer(ch.challengerJid)
        const p2 = getPlayer(ch.targetJid)
        if (!p1 || !p2) return m.reply('Data salah satu pemain tidak ditemukan!')
        if (p1.gold < ch.bet || p2.gold < ch.bet) {
          return m.reply(`Duel dadu dibatalkan karena salah satu dompet tidak cukup buat *${formatGold(ch.bet)}*! 💸`)
        }

        const r1 = [randomInt(1, 6), randomInt(1, 6)]
        const r2 = [randomInt(1, 6), randomInt(1, 6)]
        const sum1 = r1[0] + r1[1]
        const sum2 = r2[0] + r2[1]

        advanceQuestProgress(p1.jid, 'gamble', 1)
        advanceQuestProgress(p2.jid, 'gamble', 1)

        if (sum1 === sum2) {
          return m.reply(
            `🎲 *DUEL DADU — SERI!*\n\n` +
            `🔴 @${p1.jid.split('@')[0]} melempar [${r1[0]} + ${r1[1]}] = *${sum1}*\n` +
            `🔵 @${p2.jid.split('@')[0]} melempar [${r2[0]} + ${r2[1]}] = *${sum2}*\n\n` +
            `🤝 Seri! Tidak ada Gold yang berpindah tangan.`,
            { mentions: [p1.jid, p2.jid] }
          )
        }

        const winner = sum1 > sum2 ? p1 : p2
        const loser = sum1 > sum2 ? p2 : p1
        updatePlayer(winner.jid, { gold: winner.gold + ch.bet })
        updatePlayer(loser.jid, { gold: Math.max(0, loser.gold - ch.bet) })

        return m.reply(
          `🎲 *HASIL DUEL ADU DADU*\n\n` +
          `🔴 @${p1.jid.split('@')[0]} ➔ [${r1[0]} & ${r1[1]}] = *${sum1}*\n` +
          `🔵 @${p2.jid.split('@')[0]} ➔ [${r2[0]} & ${r2[1]}] = *${sum2}*\n\n` +
          formatSection('🏆 *Pemenang*', [
            `👑 *Juara:* @${winner.jid.split('@')[0]} (+${formatGold(ch.bet)})`,
            `💸 *Kalah:* @${loser.jid.split('@')[0]} (-${formatGold(ch.bet)})`
          ]),
          { mentions: [p1.jid, p2.jid] }
        )
      }

      const explicitTarget = await resolveRpgTarget(m, sock, { args })
      if (explicitTarget) {
        if (!m.isGroup) return m.reply('Adu Dadu PvP antar member cuma bisa di dalam Grup ya!')
        if (explicitTarget === player.jid || explicitTarget === m.sender) {
          return m.reply('B-Baka! Mana bisa adu dadu lawan diri sendiri?! 😤')
        }
        const targetPlayer = getPlayer(explicitTarget)
        if (!targetPlayer) return m.reply('Member yang kamu tag belum terdaftar sebagai Adventurer tahu!')

        const bet = parseBet(args, 500)
        if (player.gold < bet) return m.reply(`Dompetmu kurang buat taruhan *${formatGold(bet)}*!`)
        if (targetPlayer.gold < bet) return m.reply(`Dompet *${targetPlayer.name}* belum cukup buat taruhan *${formatGold(bet)}*!`)

        activeDiceDuels.set(targetPlayer.jid, {
          challengerJid: player.jid,
          targetJid: targetPlayer.jid,
          bet,
          expiresAt: Date.now() + 2 * 60 * 1000
        })

        const btn = new Button(sock)
          .setTitle('🎲 Tantangan Adu Dadu PvP')
          .setBody(
            `@${targetPlayer.jid.split('@')[0]}, ditantang lempar 2 dadu sama @${player.jid.split('@')[0]} nih! 😤🎲\n\n` +
            formatSection('📋 *Detail Taruhan*', [
              `🔴 *Penantang:* ${player.name}`,
              `🔵 *Target:* ${targetPlayer.name}`,
              `🪙 *Taruhan:* ${formatGold(bet)}`,
              `⏳ *Batas Waktu:* 2 Menit`
            ])
          )
          .addReply('🎲 Lempar Dadu', '.dadu accept', { icon: 'REVIEW' })
          .addReply('🏳️ Tolak', '.dadu reject', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, {
          quoted: m.raw,
          contextInfo: { mentionedJid: [player.jid, targetPlayer.jid] }
        })
      }

      // Solo Adu Dadu vs Bandar Guild
      const bet = parseBet(args, 200)
      const cd = checkRpgCooldown(player.jid, 'casino_dice', MINI_GAME_COOLDOWN)
      if (cd.onCooldown) {
        return sendActionNotice(m, sock, {
          title: '⏳ Adu Dadu Cooldown',
          text: `Dadunya lagi dikocok ulang! Tunggu *${cd.remainingText}* lagi ya!`,
          cmd: `.dadu ${bet}`,
          buttons: [
            { label: '🎲 Lempar Lagi', id: `.dadu ${bet}` },
            { label: '🃏 Blackjack', id: `.bj ${bet}` }
          ]
        })
      }

      if (player.gold < bet) return m.reply(`Dompetmu kurang buat taruhan *${formatGold(bet)}*!`)

      setRpgCooldown(player.jid, 'casino_dice')
      const myDice = [randomInt(1, 6), randomInt(1, 6)]
      const botDice = [randomInt(1, 6), randomInt(1, 6)]
      const mySum = myDice[0] + myDice[1]
      const botSum = botDice[0] + botDice[1]

      let net = 0
      let titleOutcome = '🤝 Seri! Taruhan Dikembalikan'
      if (mySum > botSum) {
        net = Math.floor(bet * 0.95)
        titleOutcome = '🎉 Kamu Menang Lawan Bandar!'
      } else if (mySum < botSum) {
        net = -bet
        titleOutcome = '💨 Kamu Kalah dari Bandar!'
      }

      const updated = updatePlayer(player.jid, { gold: Math.max(0, player.gold + net) })
      const completed = advanceQuestProgress(player.jid, 'gamble', 1)

      const btn = new Button(sock)
        .setTitle('🎲 Adu Dadu Bandar Guild')
        .setBody(
          `👤 *Dadu Kamu:* [${myDice[0]} & ${myDice[1]}] ➔ *Total ${mySum}*\n` +
          `🤖 *Dadu Bandar:* [${botDice[0]} & ${botDice[1]}] ➔ *Total ${botSum}*\n\n` +
          formatSection(titleOutcome, [
            `🪙 *Taruhan:* ${formatGold(bet)}`,
            `📊 *Profit / Rugi:* ${net > 0 ? `+${formatGold(net)}` : net < 0 ? `-${formatGold(Math.abs(net))}` : '0 Gold'}`,
            `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
          ]) +
          formatQuestNotice(completed)
        )
        .addReply(`🎲 Main Lagi (${bet})`, `.dadu ${bet}`, { icon: 'REVIEW' })
        .addReply('🎰 Mesin Slot', `.slot ${bet}`, { icon: 'REVIEW' })
        .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 4. BLACKJACK 21 (.bj / .blackjack)
    if (['bj', 'blackjack'].includes(cmd)) {
      let session = activeBlackjacks.get(player.jid)
      if (session && Date.now() > session.expiresAt) {
        activeBlackjacks.delete(player.jid)
        session = null
      }

      if (['hit', 'tambah'].includes(sub)) {
        if (!session) return m.reply('Kamu belum punya meja Blackjack aktif! Mulai pakai *.bj [taruhan]* 🃏')
        session.playerHand.push(session.deck.pop())
        const pVal = handValue(session.playerHand)

        if (pVal > 21) {
          activeBlackjacks.delete(player.jid)
          const completed = advanceQuestProgress(player.jid, 'gamble', 1)
          const updated = getPlayer(player.jid)
          const btn = new Button(sock)
            .setTitle('🃏 Blackjack — BUST! (Lewat 21)')
            .setBody(
              `Aduh kelewatan *${pVal}*! Taruhan *${formatGold(session.bet)}* melayang deh! 😤💸\n\n` +
              formatSection('🎴 *Meja Kartu*', [
                `👤 *Kartu Kamu (${pVal}):* ${formatHand(session.playerHand)}`,
                `🤖 *Kartu Dealer (${handValue(session.dealerHand)}):* ${formatHand(session.dealerHand)}`,
                `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
              ]) +
              formatQuestNotice(completed)
            )
            .addReply(`🃏 Main Lagi (${session.bet})`, `.bj ${session.bet}`, { icon: 'REVIEW' })
            .addReply('🎰 Mesin Slot', `.slot ${session.bet}`, { icon: 'REVIEW' })
          applyCommandFooter(btn)
          return btn.send(m.chat, { quoted: m.raw })
        }

        if (pVal === 21) {
          // Otomatis Stand pada angka tepat 21
          return resolveBlackjackStand(m, sock, session, player.jid)
        }

        const btn = new Button(sock)
          .setTitle('🃏 Blackjack — Giliran Kamu')
          .setBody(
            formatSection('🎴 *Kartu di Meja*', [
              `👤 *Kartu Kamu (${pVal}):* ${formatHand(session.playerHand)}`,
              `🤖 *Dealer:* [${session.dealerHand[0].label}] [❓]`,
              `🪙 *Taruhan:* ${formatGold(session.bet)}`
            ])
          )
          .addReply('🃏 Hit (Tambah)', '.bj hit', { icon: 'REVIEW' })
          .addReply('🛑 Stand (Tahan)', '.bj stand', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      if (['stand', 'tahan', 'stop'].includes(sub)) {
        if (!session) return m.reply('Kamu belum punya meja Blackjack aktif! Mulai pakai *.bj [taruhan]* 🃏')
        return resolveBlackjackStand(m, sock, session, player.jid)
      }

      if (session) {
        const pVal = handValue(session.playerHand)
        const btn = new Button(sock)
          .setTitle('🃏 Meja Blackjack Aktif')
          .setBody(
            `Selesaikan dulu meja Blackjack-mu yang masih aktif! 😤\n\n` +
            formatSection('🎴 *Kartu Saat Ini*', [
              `👤 *Kamu (${pVal}):* ${formatHand(session.playerHand)}`,
              `🤖 *Dealer:* [${session.dealerHand[0].label}] [❓]`,
              `🪙 *Taruhan:* ${formatGold(session.bet)}`
            ])
          )
          .addReply('🃏 Hit', '.bj hit', { icon: 'REVIEW' })
          .addReply('🛑 Stand', '.bj stand', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const bet = parseBet(args, 300)
      if (player.gold < bet) return m.reply(`Dompetmu kurang buat taruhan *${formatGold(bet)}*!`)

      // Potong taruhan di awal agar aman dari cheat
      updatePlayer(player.jid, { gold: player.gold - bet })

      const deck = createDeck()
      const playerHand = [deck.pop(), deck.pop()]
      const dealerHand = [deck.pop(), deck.pop()]
      const pVal = handValue(playerHand)
      const dVal = handValue(dealerHand)

      if (pVal === 21) {
        const payout = dVal === 21 ? bet : Math.floor(bet * 2.5)
        const latest = getPlayer(player.jid)
        const updated = updatePlayer(player.jid, { gold: latest.gold + payout })
        const completed = advanceQuestProgress(player.jid, 'gamble', 1)

        const btn = new Button(sock)
          .setTitle(dVal === 21 ? '🃏 Blackjack — SERI!' : '🃏 NATURAL BLACKJACK (21)!')
          .setBody(
            formatSection('🎴 *Hasil Langsung*', [
              `👤 *Kamu (${pVal}):* ${formatHand(playerHand)}`,
              `🤖 *Dealer (${dVal}):* ${formatHand(dealerHand)}`,
              `🪙 *Diterima:* ${formatGold(payout)}`,
              `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
            ]) +
            formatQuestNotice(completed)
          )
          .addReply(`🃏 Main Lagi (${bet})`, `.bj ${bet}`, { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      activeBlackjacks.set(player.jid, {
        bet,
        deck,
        playerHand,
        dealerHand,
        expiresAt: Date.now() + 3 * 60 * 1000
      })

      const btn = new Button(sock)
        .setTitle('🃏 Meja Blackjack 21')
        .setBody(
          `Taruhan *${formatGold(bet)}* dipasang! Pilih *Hit* untuk ambil kartu atau *Stand* untuk adu sama Dealer! 😤\n\n` +
          formatSection('🎴 *Kartu Awal*', [
            `👤 *Kartu Kamu (${pVal}):* ${formatHand(playerHand)}`,
            `🤖 *Kartu Dealer:* [${dealerHand[0].label}] [❓]`
          ])
        )
        .addReply('🃏 Hit (Tambah)', '.bj hit', { icon: 'REVIEW' })
        .addReply('🛑 Stand (Tahan)', '.bj stand', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 5. DASHBOARD KASINO GUILD (.casino)
    const btn = new Button(sock)
      .setTitle('🎰 Kasino & Mini-Game Guild')
      .setBody(
        `Iseng nunggu cooldown dungeon atau mau gandakan Gold dompetmu? Hati-hati bangkrut ya, baka! 😤🪙\n\n` +
        `👛 *Dompet Kamu:* ${formatGold(player.gold)}\n\n` +
        formatSection('🎮 *Permainan Tersedia*', [
          `🎰 *\`.slot [bet]\`* — Mesin Slot 3x3 (5 Garis • Cooldown 15 detik • Max 50x!)`,
          `🪙 *\`.cf [head/tail] [bet]\`* — Coinflip Solo atau *\`.cf @tag [bet]\`* PvP`,
          `🎲 *\`.dadu [bet]\`* — Adu Dadu Solo atau *\`.dadu @tag [bet]\`* PvP`,
          `🃏 *\`.bj [bet]\`* — Blackjack 21 interaktif lawan Dealer`
        ])
      )
      .addReply('🎰 Slot 200', '.slot 200', { icon: 'REVIEW' })
      .addReply('🪙 Coinflip 200', '.cf head 200', { icon: 'REVIEW' })
      .addReply('🎲 Dadu 200', '.dadu 200', { icon: 'REVIEW' })
      .addReply('🃏 Blackjack 300', '.bj 300', { icon: 'REVIEW' })
      .addReply('🏦 Bank ATM', '.bank', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

async function resolveBlackjackStand(m, sock, session, playerJid) {
  activeBlackjacks.delete(playerJid)

  while (handValue(session.dealerHand) < 17 && session.deck.length > 0) {
    session.dealerHand.push(session.deck.pop())
  }

  const pVal = handValue(session.playerHand)
  const dVal = handValue(session.dealerHand)
  const latest = getPlayer(playerJid)

  let payout = 0
  let resultTitle = '💨 Kamu Kalah dari Dealer!'
  if (dVal > 21 || pVal > dVal) {
    payout = session.bet * 2
    resultTitle = dVal > 21 ? '🎉 Dealer Bust! Kamu Menang!' : '🎉 Kamu Menang!'
  } else if (pVal === dVal) {
    payout = session.bet
    resultTitle = '🤝 Seri! Taruhan Dikembalikan'
  }

  const updated = updatePlayer(playerJid, { gold: (latest?.gold || 0) + payout })
  const completed = advanceQuestProgress(playerJid, 'gamble', 1)

  const btn = new Button(sock)
    .setTitle(`🃏 Blackjack — ${resultTitle}`)
    .setBody(
      formatSection('🎴 *Showdown Meja Kartu*', [
        `👤 *Kartu Kamu (${pVal}):* ${formatHand(session.playerHand)}`,
        `🤖 *Kartu Dealer (${dVal}):* ${formatHand(session.dealerHand)}`,
        `🪙 *Taruhan:* ${formatGold(session.bet)} ➔ *Diterima:* ${formatGold(payout)}`,
        `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
      ]) +
      formatQuestNotice(completed)
    )
    .addReply(`🃏 Main Lagi (${session.bet})`, `.bj ${session.bet}`, { icon: 'REVIEW' })
    .addReply('🎰 Mesin Slot', `.slot ${session.bet}`, { icon: 'REVIEW' })
    .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
  applyCommandFooter(btn)
  return btn.send(m.chat, { quoted: m.raw })
}

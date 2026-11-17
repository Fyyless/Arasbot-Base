// plugins/rpg/casino.js

import crypto from 'crypto'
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
  activeSuits,
  activeMines,
  ensurePlayer,
  randomInt,
  formatSection,
  formatQuestNotice,
  getBotPhoneNumber,
  sendActionNotice,
  sendPrivateButton,
  resolveRpgTarget
} from '../../lib/rpg/combat.js'

const SLOT_COOLDOWN = 15 * 1000 // Cooldown khusus mesin slot: 15 detik
const MINI_GAME_COOLDOWN = 8 * 1000
const MINES_TTL = 5 * 60 * 1000
const MIN_BET = 100
const MAX_BET = 50000

const MINES_COORDS = [
  'A1', 'A2', 'A3', 'A4',
  'B1', 'B2', 'B3', 'B4',
  'C1', 'C2', 'C3', 'C4',
  'D1', 'D2', 'D3', 'D4'
]

function parseMinesCoord(raw) {
  if (!raw) return -1
  const clean = String(raw).trim().toUpperCase()
  const idx = MINES_COORDS.indexOf(clean)
  if (idx !== -1) return idx
  if (/^([1-9]|1[0-6])$/.test(clean)) return parseInt(clean, 10) - 1
  return -1
}

function renderMinesGrid(session, revealAll = false) {
  const rowLabels = ['🅰️', '🅱️', '🇨', '🇩']
  const lines = ['⬛ 1️⃣ 2️⃣ 3️⃣ 4️⃣']
  for (let r = 0; r < 4; r++) {
    const cells = []
    for (let c = 0; c < 4; c++) {
      const idx = r * 4 + c
      if (session.boomIdx === idx) {
        cells.push('💥')
      } else if (session.revealed.has(idx)) {
        cells.push('💎')
      } else if (revealAll && session.bombs.has(idx)) {
        cells.push('💣')
      } else if (revealAll) {
        cells.push('🔹')
      } else {
        cells.push('⬜')
      }
    }
    lines.push(`${rowLabels[r]} ${cells.join(' ')}`)
  }
  return lines.join('\n')
}

function computeNextMinesMultiplier(currentMult, safeOpened, bombsCount) {
  const remainingTotal = 16 - safeOpened
  const remainingSafe = (16 - bombsCount) - safeOpened
  if (remainingSafe <= 0) return currentMult
  return Number((currentMult * (remainingTotal / remainingSafe) * 0.97).toFixed(2))
}

function buildMinesHud(client, session, note = '') {
  const safeTotal = 16 - session.bombs.size
  const currentPayout = session.revealed.size > 0
    ? Math.floor(session.bet * session.multiplier)
    : session.bet
  const nextMult = computeNextMinesMultiplier(session.multiplier, session.revealed.size, session.bombs.size)

  const btn = new Button(client)
    .setTitle(`💣 Mines 4x4 (${session.bombs.size} Bom)`)
    .setBody(
      `Buka kotak berlian satu per satu tanpa menyentuh *💣 Bom*!\n\n` +
      `${renderMinesGrid(session, false)}\n\n` +
      formatSection('📊 *Meja Taruhan*', [
        `🪙 *Taruhan Awal:* ${formatGold(session.bet)}`,
        `📈 *Multiplier:* *${session.multiplier.toFixed(2)}x* _(Berikutnya: ${nextMult.toFixed(2)}x)_`,
        `💎 *Terbuka:* ${session.revealed.size}/${safeTotal} kotak aman`,
        session.revealed.size > 0 ? `💸 *Siap Cashout:* *${formatGold(currentPayout)}*` : `💡 _Buka minimal 1 kotak untuk membuka Cashout_`
      ]) +
      (note ? `\n\n📌 _${note}_` : '')
    )

  const sel = btn.addSelection('⛏️ Pilih Kotak Mines').makeSection('Buka Koordinat Aman', 'Buka')
  for (let i = 0; i < 16; i++) {
    if (!session.revealed.has(i)) {
      sel.makeRow('', `💎 Buka Kotak ${MINES_COORDS[i]}`, `Pilih petak ${MINES_COORDS[i]}`, `.mines ${MINES_COORDS[i]}`)
    }
  }

  if (session.revealed.size > 0) {
    btn.addReply(`💸 Cashout (${formatGold(currentPayout)})`, '.mines cashout', { icon: 'REVIEW' })
  }
  btn.addReply('🎰 Menu Kasino', '.casino', { icon: 'REVIEW' })
  applyCommandFooter(btn)
  return btn
}

const SUIT_CHOICES = {
  batu: { id: 'batu', emoji: '🪨', label: 'Batu', beats: 'gunting' },
  gunting: { id: 'gunting', emoji: '✂️', label: 'Gunting', beats: 'kertas' },
  kertas: { id: 'kertas', emoji: '📄', label: 'Kertas', beats: 'batu' }
}

function normalizeSuitChoice(raw) {
  if (!raw) return null
  const q = String(raw).toLowerCase().trim()
  if (['batu', 'rock', 'b', 'stone'].includes(q)) return 'batu'
  if (['gunting', 'scissors', 'scissor', 'g'].includes(q)) return 'gunting'
  if (['kertas', 'paper', 'k'].includes(q)) return 'kertas'
  return null
}

function judgeSuit(pick1, pick2) {
  if (pick1 === pick2) return 0
  return SUIT_CHOICES[pick1]?.beats === pick2 ? 1 : 2
}

function pruneExpiredSuits(now = Date.now()) {
  for (const [id, sess] of activeSuits.entries()) {
    if (!sess || now > sess.expiresAt) {
      activeSuits.delete(id)
    }
  }
}

function findPendingSuitForGroup(chatJid, playerJid, sessionIdArg = null) {
  pruneExpiredSuits()
  if (sessionIdArg && activeSuits.has(sessionIdArg)) {
    const s = activeSuits.get(sessionIdArg)
    if (s.groupJid === chatJid && (s.p1.jid === playerJid || s.p2.jid === playerJid)) return s
  }
  let latest = null
  for (const sess of activeSuits.values()) {
    if (sess.groupJid === chatJid && (sess.p1.jid === playerJid || sess.p2.jid === playerJid)) {
      if (!latest || sess.createdAt > latest.createdAt) latest = sess
    }
  }
  return latest
}

function findActiveSuitForDm(playerJid, sessionIdArg = null) {
  pruneExpiredSuits()
  if (sessionIdArg && activeSuits.has(sessionIdArg)) {
    const s = activeSuits.get(sessionIdArg)
    if (s.p1.jid === playerJid || s.p2.jid === playerJid) return s
  }
  let latest = null
  for (const sess of activeSuits.values()) {
    if (sess.p1.jid === playerJid || sess.p2.jid === playerJid) {
      if (!latest || sess.createdAt > latest.createdAt) latest = sess
    }
  }
  return latest
}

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
  alias: ['judi', 'slot', 'slots', 'coinflip', 'cf', 'dadu', 'dice', 'bj', 'blackjack', 'suit', 'rps', 'suits', 'mines', 'ranjau', 'bom'],
  category: 'rpg',
  description: 'Kasino Guild & Mini-Game Taruhan Cepat (Slot 15s CD, Coinflip, Dadu, Blackjack, Suit, Mines)',

  async execute(m, { client, args }) {
    const cmd = m.command
    const sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, client, { checkJail: true })
    if (!stats) return

    const { player } = stats

    // 1. MESIN SLOT (.slot / .slots / .judi)
    if (['slot', 'slots', 'judi'].includes(cmd)) {
      const bet = parseBet(args, 200)

      const cd = checkRpgCooldown(player.jid, 'casino_slot', SLOT_COOLDOWN)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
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
      const btn = new Button(client)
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

      const explicitTarget = await resolveRpgTarget(m, client, { args })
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

        const btn = new Button(client)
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

        return sendPrivateButton(btn, m, client, [player.jid, targetPlayer.jid], {
          mentions: [player.jid, targetPlayer.jid],
          contextInfo: { mentionedJid: [player.jid, targetPlayer.jid] },
          publicIntro: `🪙 @${player.jid.split('@')[0]} menantang @${targetPlayer.jid.split('@')[0]} bermain *Coinflip PvP (${formatGold(bet)})*! _(Undangan dikirim privat 🔒)_`,
          publicMentions: [player.jid, targetPlayer.jid]
        })
      }

      // Solo Coinflip vs Bandar
      const sideMap = { head: 'head', heads: 'head', gambar: 'head', h: 'head', tail: 'tail', tails: 'tail', angka: 'tail', t: 'tail' }
      const chosenSide = sideMap[sub] || sideMap[(args[1] || '').toLowerCase()]
      if (!chosenSide && !/^\d+$/.test(sub)) {
        const btn = new Button(client)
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
        return sendActionNotice(m, client, {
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

      const btn = new Button(client)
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

      const explicitTarget = await resolveRpgTarget(m, client, { args })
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

        const btn = new Button(client)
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

        return sendPrivateButton(btn, m, client, [player.jid, targetPlayer.jid], {
          mentions: [player.jid, targetPlayer.jid],
          contextInfo: { mentionedJid: [player.jid, targetPlayer.jid] },
          publicIntro: `🎲 @${player.jid.split('@')[0]} mengajak @${targetPlayer.jid.split('@')[0]} *Adu Dadu PvP (${formatGold(bet)})*! _(Undangan dikirim privat 🔒)_`,
          publicMentions: [player.jid, targetPlayer.jid]
        })
      }

      // Solo Adu Dadu vs Bandar Guild
      const bet = parseBet(args, 200)
      const cd = checkRpgCooldown(player.jid, 'casino_dice', MINI_GAME_COOLDOWN)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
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

      const btn = new Button(client)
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
          const btn = new Button(client)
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
          return resolveBlackjackStand(m, client, session, player.jid)
        }

        const btn = new Button(client)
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
        return sendPrivateButton(btn, m, client, [player.jid, m.sender])
      }

      if (['stand', 'tahan', 'stop'].includes(sub)) {
        if (!session) return m.reply('Kamu belum punya meja Blackjack aktif! Mulai pakai *.bj [taruhan]* 🃏')
        return resolveBlackjackStand(m, client, session, player.jid)
      }

      if (session) {
        const pVal = handValue(session.playerHand)
        const btn = new Button(client)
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
        return sendPrivateButton(btn, m, client, [player.jid, m.sender])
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

        const btn = new Button(client)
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

      const btn = new Button(client)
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
      return sendPrivateButton(btn, m, client, [player.jid, m.sender], {
        publicIntro: `🃏 @${player.jid.split('@')[0]} membuka meja *Blackjack 21* dengan taruhan *${formatGold(bet)}*! _(Kartu disembunyikan 🔒)_`,
        publicMentions: [player.jid]
      })
    }

    // 5. SUIT BATU-GUNTING-KERTAS SOLO & PVP RAHASIA VIA sPR (.suit / .rps)
    if (['suit', 'rps', 'suits'].includes(cmd)) {
      if (['reject', 'tolak', 'batal', 'cancel'].includes(sub)) {
        const sess = m.isGroup
          ? findPendingSuitForGroup(m.chat, player.jid, args[1])
          : findActiveSuitForDm(player.jid, args[1])
        if (!sess) return m.reply('Nggak ada tantangan Suit PvP yang aktif saat ini tahu! 😒')
        activeSuits.delete(sess.id)

        const cancelMsg = `🏳️ @${player.jid.split('@')[0]} membatalkan tantangan *Suit PvP* melawan @${(sess.p1.jid === player.jid ? sess.p2.jid : sess.p1.jid).split('@')[0]}!`
        if (!m.isGroup && sess.groupJid && client?.message?.send) {
          await client.message.send(sess.groupJid, {
            type: 'text',
            text: cancelMsg
          }, { mentions: [sess.p1.jid, sess.p2.jid] }).catch(() => {})
        }
        return m.reply(cancelMsg, { mentions: [sess.p1.jid, sess.p2.jid] })
      }

      const directDmPick = !m.isGroup && normalizeSuitChoice(sub) && findActiveSuitForDm(player.jid, args[1])
      if (sub === 'secret' || directDmPick) {
        if (m.isGroup) {
          return m.reply('🤫 Kirim pilihan rahasia Suit lewat *DM/Chat Pribadi Bot* ya biar nggak dicontek lawan!')
        }

        let sessionIdArg = null
        let pickKey = null
        if (sub === 'secret') {
          const a1Pick = normalizeSuitChoice(args[1])
          const a2Pick = normalizeSuitChoice(args[2])
          if (a2Pick) {
            sessionIdArg = args[1]
            pickKey = a2Pick
          } else if (a1Pick) {
            pickKey = a1Pick
            sessionIdArg = args[2] || null
          }
        } else {
          pickKey = normalizeSuitChoice(sub)
          sessionIdArg = args[1] || null
        }

        if (!pickKey) {
          return m.reply('Pilihan Suit tidak valid! Pilih *batu*, *kertas*, atau *gunting* ya!')
        }

        const sess = findActiveSuitForDm(player.jid, sessionIdArg)
        if (!sess) {
          return m.reply('Tantangan Suit PvP tidak ditemukan atau sudah kedaluwarsa (2 menit)! 😤')
        }

        if (sess.picks[player.jid]) {
          const locked = SUIT_CHOICES[sess.picks[player.jid]]
          return m.reply(`🔒 Pilihanmu sudah dikunci sebagai *${locked.emoji} ${locked.label}*! Menunggu lawan memilih lewat DM.`)
        }

        sess.picks[player.jid] = pickKey
        const oppRole = sess.p1.jid === player.jid ? sess.p2 : sess.p1

        if (!sess.picks[oppRole.jid]) {
          const pickedMeta = SUIT_CHOICES[pickKey]
          if (sess.groupJid && client?.message?.send) {
            await client.message.send(sess.groupJid, {
              type: 'text',
              text: `🔒 @${player.jid.split('@')[0]} sudah mengunci pilihan *Suit PvP*! Tinggal menunggu @${oppRole.jid.split('@')[0]} memilih lewat DM~`
            }, { mentions: [player.jid, oppRole.jid] }).catch(() => {})
          }
          return m.reply(
            `🔒 *PILIHAN SUIT TERKUNCI!*\n\n` +
            formatSection('🤫 *Kartu Rahasiamu*', [
              `🎯 *Pilihan:* ${pickedMeta.emoji} *${pickedMeta.label}*`,
              `🪙 *Taruhan:* ${formatGold(sess.bet)}`,
              `⏳ *Status:* Menunggu *${oppRole.name}* memilih lewat DM Bot...`
            ])
          )
        }

        // Kedua pemain sudah memilih -> hapus sesi lebih dulu agar atomik, lalu umumkan ke grup
        activeSuits.delete(sess.id)

        const p1 = getPlayer(sess.p1.jid)
        const p2 = getPlayer(sess.p2.jid)
        if (!p1 || !p2 || p1.gold < sess.bet || p2.gold < sess.bet) {
          const cancelNote = `💸 Duel Suit PvP dibatalkan karena saldo salah satu pemain tidak lagi cukup untuk taruhan *${formatGold(sess.bet)}*!`
          if (sess.groupJid && client?.message?.send) {
            await client.message.send(sess.groupJid, { type: 'text', text: cancelNote }, { mentions: [sess.p1.jid, sess.p2.jid] }).catch(() => {})
          }
          return m.reply(cancelNote)
        }

        const pick1 = sess.picks[p1.jid]
        const pick2 = sess.picks[p2.jid]
        const m1 = SUIT_CHOICES[pick1]
        const m2 = SUIT_CHOICES[pick2]
        const outcome = judgeSuit(pick1, pick2)

        advanceQuestProgress(p1.jid, 'gamble', 1)
        advanceQuestProgress(p2.jid, 'gamble', 1)

        if (outcome === 0) {
          const drawBtn = new Button(client)
            .setTitle('✌️ Hasil Suit PvP — SERI!')
            .setBody(
              `Kedua pemain memilih *${m1.emoji} ${m1.label}* di waktu yang sama! 😤🤝\n\n` +
              formatSection('🃏 *Showdown Pilihan Rahasia*', [
                `🔴 @${p1.jid.split('@')[0]} ➔ ${m1.emoji} *${m1.label}*`,
                `🔵 @${p2.jid.split('@')[0]} ➔ ${m2.emoji} *${m2.label}*`,
                `🤝 *Hasil:* Seri! Tidak ada Gold yang berpindah tangan.`
              ])
            )
            .addReply('🎰 Kasino', '.casino', { icon: 'REVIEW' })
            .addReply('🏦 Bank ATM', '.bank', { icon: 'REVIEW' })
          applyCommandFooter(drawBtn)

          await drawBtn.send(sess.groupJid, {
            mentions: [p1.jid, p2.jid],
            contextInfo: { mentionedJid: [p1.jid, p2.jid] }
          })
          return m.reply(`🤝 Pilihan terkunci (*${m2.emoji} ${m2.label}* / *${m1.emoji} ${m1.label}*)! Hasil *Seri* sudah diumumkan ke grup!`)
        }

        const winner = outcome === 1 ? p1 : p2
        const loser = outcome === 1 ? p2 : p1
        updatePlayer(winner.jid, { gold: winner.gold + sess.bet })
        updatePlayer(loser.jid, { gold: Math.max(0, loser.gold - sess.bet) })

        const resBtn = new Button(client)
          .setTitle('✌️ Hasil Duel Suit PvP')
          .setBody(
            `Kedua pilihan rahasia akhirnya dibuka! Ini pemenang duel *Suit PvP* kali ini! 🔥\n\n` +
            formatSection('🃏 *Showdown Pilihan*', [
              `🔴 @${p1.jid.split('@')[0]} ➔ ${m1.emoji} *${m1.label}*`,
              `🔵 @${p2.jid.split('@')[0]} ➔ ${m2.emoji} *${m2.label}*`
            ]) +
            `\n\n` +
            formatSection('🏆 *Pemenang*', [
              `👑 *Juara:* @${winner.jid.split('@')[0]} (+${formatGold(sess.bet)})`,
              `💸 *Kalah:* @${loser.jid.split('@')[0]} (-${formatGold(sess.bet)})`
            ])
          )
          .addReply('🎰 Kasino', '.casino', { icon: 'REVIEW' })
          .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
        applyCommandFooter(resBtn)

        await resBtn.send(sess.groupJid, {
          mentions: [p1.jid, p2.jid],
          contextInfo: { mentionedJid: [p1.jid, p2.jid] }
        })
        return m.reply(`✅ Pilihan terkunci! Hasil akhir *Suit PvP* sudah diumumkan di grup — selamat/cek hasilnya di sana ya!`)
      }

      // Challenge PvP di Grup (.suit @tag [bet])
      const explicitTarget = await resolveRpgTarget(m, client, { args })
      if (explicitTarget) {
        if (!m.isGroup) return m.reply('Suit PvP antar member cuma bisa dimulai di dalam Grup ya!')
        if (explicitTarget === player.jid || explicitTarget === m.sender) {
          return m.reply('B-Baka! Mana bisa main Suit PvP lawan diri sendiri?! 😤')
        }

        const targetPlayer = getPlayer(explicitTarget)
        if (!targetPlayer) return m.reply('Member yang kamu tag belum terdaftar sebagai Adventurer tahu!')

        const bet = parseBet(args, 500)
        if (player.gold < bet) return m.reply(`Dompetmu kurang buat taruhan *${formatGold(bet)}*!`)
        if (targetPlayer.gold < bet) return m.reply(`Dompet *${targetPlayer.name}* belum cukup buat taruhan *${formatGold(bet)}*!`)

        pruneExpiredSuits()
        // Bersihkan tantangan lama antara pasangan yang sama agar rapi
        for (const [oldId, oldSess] of activeSuits.entries()) {
          const samePair =
            oldSess.groupJid === m.chat &&
            ((oldSess.p1.jid === player.jid && oldSess.p2.jid === targetPlayer.jid) ||
              (oldSess.p1.jid === targetPlayer.jid && oldSess.p2.jid === player.jid))
          if (samePair) activeSuits.delete(oldId)
        }

        const sessId = crypto.randomBytes(3).toString('hex')
        activeSuits.set(sessId, {
          id: sessId,
          groupJid: m.chat,
          p1: { jid: player.jid, name: player.name },
          p2: { jid: targetPlayer.jid, name: targetPlayer.name },
          bet,
          picks: {},
          createdAt: Date.now(),
          expiresAt: Date.now() + 2 * 60 * 1000
        })

        const botPhone = getBotPhoneNumber(client)
        const dmHintLines = [
          `🔴 *Pemain 1:* ${player.name}`,
          `🔵 *Pemain 2:* ${targetPlayer.name}`,
          `🪙 *Taruhan:* ${formatGold(bet)}`,
          `🔑 *Kode Sesi:* \`${sessId}\` _(Batas 2 Menit)_`
        ]

        const btn = new Button(client)
          .setTitle('✌️ Tantangan Suit PvP (Rahasia)')
          .setBody(
            `@${player.jid.split('@')[0]} vs @${targetPlayer.jid.split('@')[0]}! Biar nggak saling nyontek, pilih langkahmu secara rahasia lewat *DM Bot* lalu hasil otomatis keluar di grup ini! 🔒😤\n\n` +
            formatSection('📋 *Detail Duel*', dmHintLines) +
            `\n\n💡 _Klik tombol di bawah untuk langsung pilih di DM Bot, atau chat DM manual:_ \`.suit secret ${sessId} batu/kertas/gunting\``
          )

        if (botPhone) {
          btn
            .addUrl('🪨 Pilih Batu (DM)', `https://wa.me/${botPhone}?text=${encodeURIComponent(`.suit secret ${sessId} batu`)}`)
            .addUrl('📄 Pilih Kertas (DM)', `https://wa.me/${botPhone}?text=${encodeURIComponent(`.suit secret ${sessId} kertas`)}`)
            .addUrl('✂️ Pilih Gunting (DM)', `https://wa.me/${botPhone}?text=${encodeURIComponent(`.suit secret ${sessId} gunting`)}`)
        }
        btn.addReply('🏳️ Tolak / Batal', `.suit reject ${sessId}`, { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return sendPrivateButton(btn, m, client, [player.jid, targetPlayer.jid], {
          mentions: [player.jid, targetPlayer.jid],
          contextInfo: { mentionedJid: [player.jid, targetPlayer.jid] },
          publicIntro: `✌️ @${player.jid.split('@')[0]} menantang @${targetPlayer.jid.split('@')[0]} berduel *Suit PvP (${formatGold(bet)})*! _(Panel rahasia dikirim ke pemain 🔒)_`,
          publicMentions: [player.jid, targetPlayer.jid]
        })
      }

      // Solo Suit vs Bandar Guild (.suit [batu/kertas/gunting] [bet])
      const soloPick = normalizeSuitChoice(sub)
      const bet = parseBet(args, 200)

      if (!soloPick) {
        const btn = new Button(client)
          .setTitle('✌️ Suit Batu-Gunting-Kertas')
          .setBody(
            `Pilih *Batu*, *Kertas*, atau *Gunting* buat adu nasib lawan Bandar Guild, atau tag teman pakai *\`.suit @tag [bet]\`* buat duel PvP rahasia via DM! 😤✨\n\n` +
            formatSection('📋 *Aturan*', [
              `🪨 Batu kalahkan ✂️ Gunting`,
              `✂️ Gunting kalahkan 📄 Kertas`,
              `📄 Kertas kalahkan 🪨 Batu`,
              `🪙 *Taruhan Default:* 200 Gold (Menang +95%)`
            ])
          )
          .addReply('🪨 Pilih Batu', `.suit batu ${bet}`, { icon: 'REVIEW' })
          .addReply('📄 Pilih Kertas', `.suit kertas ${bet}`, { icon: 'REVIEW' })
          .addReply('✂️ Pilih Gunting', `.suit gunting ${bet}`, { icon: 'REVIEW' })
          .addReply('🎰 Menu Kasino', '.casino', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const cd = checkRpgCooldown(player.jid, 'casino_suit', MINI_GAME_COOLDOWN)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
          title: '⏳ Suit Cooldown',
          text: `Bandar lagi siap-siap nge-roll! Tunggu *${cd.remainingText}* lagi ya!`,
          cmd: `.suit ${soloPick} ${bet}`,
          buttons: [
            { label: '🪨 Batu', id: `.suit batu ${bet}` },
            { label: '📄 Kertas', id: `.suit kertas ${bet}` },
            { label: '✂️ Gunting', id: `.suit gunting ${bet}` }
          ]
        })
      }

      if (player.gold < bet) return m.reply(`Dompetmu kurang buat taruhan *${formatGold(bet)}*!`)

      setRpgCooldown(player.jid, 'casino_suit')
      const keys = ['batu', 'kertas', 'gunting']
      const botPick = keys[randomInt(0, keys.length - 1)]
      const outcome = judgeSuit(soloPick, botPick)
      const myMeta = SUIT_CHOICES[soloPick]
      const botMeta = SUIT_CHOICES[botPick]

      let net = 0
      let titleOutcome = '🤝 Seri! Taruhan Dikembalikan'
      if (outcome === 1) {
        net = Math.floor(bet * 0.95)
        titleOutcome = '🎉 Kamu Menang Lawan Bandar!'
      } else if (outcome === 2) {
        net = -bet
        titleOutcome = '💨 Kamu Kalah dari Bandar!'
      }

      const updated = updatePlayer(player.jid, { gold: Math.max(0, player.gold + net) })
      const completed = advanceQuestProgress(player.jid, 'gamble', 1)

      const btn = new Button(client)
        .setTitle('✌️ Hasil Suit vs Bandar')
        .setBody(
          `👤 *Kamu:* ${myMeta.emoji} *${myMeta.label}*\n` +
          `🤖 *Bandar:* ${botMeta.emoji} *${botMeta.label}*\n\n` +
          formatSection(titleOutcome, [
            `🪙 *Taruhan:* ${formatGold(bet)}`,
            `📊 *Profit / Rugi:* ${net > 0 ? `+${formatGold(net)}` : net < 0 ? `-${formatGold(Math.abs(net))}` : '0 Gold'}`,
            `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
          ]) +
          formatQuestNotice(completed)
        )
        .addReply('🪨 Batu Lagi', `.suit batu ${bet}`, { icon: 'REVIEW' })
        .addReply('📄 Kertas Lagi', `.suit kertas ${bet}`, { icon: 'REVIEW' })
        .addReply('✂️ Gunting Lagi', `.suit gunting ${bet}`, { icon: 'REVIEW' })
        .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
      applyCommandFooter(btn)
      return btn.send(m.chat, { quoted: m.raw })
    }

    // 6. MINES 4x4 ESCALATING CASINO (.mines / .ranjau / .bom)
    if (['mines', 'ranjau', 'bom'].includes(cmd)) {
      let session = activeMines.get(player.jid)
      if (session && Date.now() > session.expiresAt) {
        activeMines.delete(player.jid)
        session = null
      }

      if (['cashout', 'ambil', 'tarik', 'stop'].includes(sub)) {
        if (!session) return m.reply('Kamu nggak punya sesi *Mines 4x4* yang aktif! Mulai pakai *.mines [bet] [bom]* 💣')
        if (session.revealed.size <= 0) {
          return m.reply('Buka minimal 1 kotak aman dulu sebelum Cashout, baka! 😤')
        }

        activeMines.delete(player.jid)
        const payout = Math.floor(session.bet * session.multiplier)
        const latest = getPlayer(player.jid)
        const updated = updatePlayer(player.jid, { gold: (latest?.gold || 0) + payout })
        const completed = advanceQuestProgress(player.jid, 'gamble', 1)

        const btn = new Button(client)
          .setTitle(`💸 Mines Cashout (${session.multiplier.toFixed(2)}x)`)
          .setBody(
            `Cakep! Kamu berhenti di waktu yang tepat dan mengantongi *${formatGold(payout)}*! 😤💎\n\n` +
            `${renderMinesGrid(session, true)}\n\n` +
            formatSection('📊 *Rincian Hasil*', [
              `🪙 *Taruhan:* ${formatGold(session.bet)} (${session.bombs.size} Bom)`,
              `💎 *Kotak Aman:* ${session.revealed.size}/${16 - session.bombs.size}`,
              `💰 *Cair:* +${formatGold(payout)}`,
              `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
            ]) +
            formatQuestNotice(completed)
          )
          .addReply(`💣 Main Lagi (${session.bet})`, `.mines ${session.bet} ${session.bombs.size}`, { icon: 'REVIEW' })
          .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const rawPick = ['buka', 'open', 'pilih'].includes(sub) ? args[1] : sub
      const pickIdx = parseMinesCoord(rawPick)
      if (pickIdx !== -1) {
        if (!session) {
          return m.reply('Belum ada meja Mines yang aktif! Mulai dulu pakai *.mines [taruhan] [jumlah_bom]*!')
        }
        if (session.revealed.has(pickIdx)) {
          const hud = buildMinesHud(client, session, `Kotak ${MINES_COORDS[pickIdx]} sudah dibuka! Pilih kotak lain.`)
          return sendPrivateButton(hud, m, client, [player.jid, m.sender])
        }

        if (session.bombs.has(pickIdx)) {
          session.boomIdx = pickIdx
          activeMines.delete(player.jid)
          const completed = advanceQuestProgress(player.jid, 'gamble', 1)
          const latest = getPlayer(player.jid)

          const btn = new Button(client)
            .setTitle('💥 DUAR! Kena Bom Mines!')
            .setBody(
              `Aduh! Kotak *${MINES_COORDS[pickIdx]}* berisi *💣 Bom*! Taruhan *${formatGold(session.bet)}* hangus deh! 😤💸\n\n` +
              `${renderMinesGrid(session, true)}\n\n` +
              formatSection('📉 *Hasil Meja*', [
                `💥 *Kena Bom:* ${MINES_COORDS[pickIdx]}`,
                `👛 *Saldo Dompet:* ${formatGold(latest.gold)}`
              ]) +
              formatQuestNotice(completed)
            )
            .addReply(`💣 Coba Lagi (${session.bet})`, `.mines ${session.bet} ${session.bombs.size}`, { icon: 'REVIEW' })
            .addReply('🎰 Menu Kasino', '.casino', { icon: 'REVIEW' })
          applyCommandFooter(btn)
          return btn.send(m.chat, { quoted: m.raw })
        }

        const nextMult = computeNextMinesMultiplier(session.multiplier, session.revealed.size, session.bombs.size)
        session.revealed.add(pickIdx)
        session.multiplier = nextMult
        session.expiresAt = Date.now() + MINES_TTL

        const safeTotal = 16 - session.bombs.size
        if (session.revealed.size >= safeTotal) {
          activeMines.delete(player.jid)
          const payout = Math.floor(session.bet * session.multiplier)
          const latest = getPlayer(player.jid)
          const updated = updatePlayer(player.jid, { gold: (latest?.gold || 0) + payout })
          const completed = advanceQuestProgress(player.jid, 'gamble', 1)

          const btn = new Button(client)
            .setTitle(`👑 FULL CLEAR MINES (${session.multiplier.toFixed(2)}x)!`)
            .setBody(
              `GILA! Seluruh *${safeTotal}* kotak aman berhasil kamu sapu bersih! 😤💎\n\n` +
              `${renderMinesGrid(session, true)}\n\n` +
              formatSection('🏆 *Jackpot Full Clear*', [
                `🪙 *Taruhan:* ${formatGold(session.bet)} (${session.bombs.size} Bom)`,
                `💰 *Total Cair:* +${formatGold(payout)}`,
                `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`
              ]) +
              formatQuestNotice(completed)
            )
            .addReply(`💣 Main Lagi (${session.bet})`, `.mines ${session.bet} ${session.bombs.size}`, { icon: 'REVIEW' })
            .addReply('🏦 Simpan Bank', '.nabung all', { icon: 'REVIEW' })
          applyCommandFooter(btn)
          return btn.send(m.chat, { quoted: m.raw })
        }

        const hud = buildMinesHud(client, session, `💎 Kotak ${MINES_COORDS[pickIdx]} AMAN! Multiplier naik ke ${session.multiplier.toFixed(2)}x!`)
        return sendPrivateButton(hud, m, client, [player.jid, m.sender])
      }

      if (session) {
        const hud = buildMinesHud(client, session)
        return sendPrivateButton(hud, m, client, [player.jid, m.sender])
      }

      const numArgs = args.filter((a) => /^\d+$/.test(a)).map((n) => parseInt(n, 10))
      const betArg = numArgs.find((n) => n >= MIN_BET) ?? 200
      const bet = Math.max(MIN_BET, Math.min(MAX_BET, betArg))
      const bombArg = numArgs.find((n) => n >= 2 && n <= 8) ?? 3
      const bombsCount = Math.max(2, Math.min(8, bombArg))

      if (player.gold < bet) {
        return m.reply(`Dompetmu kurang buat taruhan Mines *${formatGold(bet)}*!`)
      }

      // Potong taruhan di awal agar aman dari cheat
      updatePlayer(player.jid, { gold: player.gold - bet })

      const pool = Array.from({ length: 16 }, (_, i) => i)
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[pool[i], pool[j]] = [pool[j], pool[i]]
      }
      session = {
        bet,
        bombs: new Set(pool.slice(0, bombsCount)),
        revealed: new Set(),
        multiplier: 1.0,
        boomIdx: -1,
        expiresAt: Date.now() + MINES_TTL
      }
      activeMines.set(player.jid, session)

      const hud = buildMinesHud(client, session)
      return sendPrivateButton(hud, m, client, [player.jid, m.sender], {
        publicIntro: `💣 @${player.jid.split('@')[0]} membuka papan *Mines 4x4 (${bombsCount} Bom)* taruhan *${formatGold(bet)}*! _(Papan disembunyikan 🔒)_`,
        publicMentions: [player.jid]
      })
    }

    // 7. DASHBOARD KASINO GUILD (.casino)
    const btn = new Button(client)
      .setTitle('🎰 Kasino & Mini-Game Guild')
      .setBody(
        `Iseng nunggu cooldown dungeon atau mau gandakan Gold dompetmu? Hati-hati bangkrut ya, baka! 😤🪙\n\n` +
        `👛 *Dompet Kamu:* ${formatGold(player.gold)}\n\n` +
        formatSection('🎮 *Permainan Tersedia*', [
          `🎰 *\`.slot [bet]\`* — Mesin Slot 3x3 (5 Garis • Cooldown 15 detik • Max 50x!)`,
          `💣 *\`.mines [bet] [bom]\`* — Mines 4x4 (Pilih kotak aman & Cashout kapan saja!)`,
          `🪙 *\`.cf [head/tail] [bet]\`* — Coinflip Solo atau *\`.cf @tag [bet]\`* PvP`,
          `🎲 *\`.dadu [bet]\`* — Adu Dadu Solo atau *\`.dadu @tag [bet]\`* PvP`,
          `✌️ *\`.suit [batu/kertas/gunting] [bet]\`* — Suit Solo atau *\`.suit @tag [bet]\`* Rahasia DM`,
          `🃏 *\`.bj [bet]\`* — Blackjack 21 interaktif lawan Dealer`
        ])
      )
      .addReply('💣 Mines 200', '.mines 200', { icon: 'REVIEW' })
      .addReply('🎰 Slot 200', '.slot 200', { icon: 'REVIEW' })
      .addReply('✌️ Suit 200', '.suit', { icon: 'REVIEW' })
      .addReply('🎲 Dadu 200', '.dadu 200', { icon: 'REVIEW' })
      .addReply('🃏 Blackjack 300', '.bj 300', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

async function resolveBlackjackStand(m, client, session, playerJid) {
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

  const btn = new Button(client)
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

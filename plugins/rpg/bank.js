// plugins/rpg/bank.js

import { Button } from '../../lib/messageBuilder.js'
import { formatGold } from '../../lib/rpg/catalog.js'
import {
  getPlayer,
  getPlayerStats,
  updatePlayer,
  checkRpgCooldown,
  setRpgCooldown
} from '../../db/rpg.js'
import { applyCommandFooter, ensurePlayer, randomInt, formatSection, sendActionNotice, resolveRpgTarget } from '../../lib/rpg/combat.js'

const ROB_COOLDOWN = 3 * 60 * 1000
const JAIL_DURATION = 3 * 60 * 1000

export default {
  command: 'bank',
  alias: [
    'atm',
    'nabung', 'depo', 'deposit',
    'tarik', 'wd', 'withdraw',
    'tf', 'transfer', 'give',
    'rampok', 'rob', 'maling'
  ],
  category: 'rpg',
  description: 'Bank ATM Guild, Nabung, Tarik, Transfer Gold, & Rampok Dompet Member',

  async execute(m, { client, args }) {
    const cmd = m.command
    const stats = await ensurePlayer(m, client, { checkJail: true })
    if (!stats) return

    const { player, bankCap } = stats

    // 1. NABUNG / DEPOSIT KE BANK (.nabung / .depo [jumlah/all])
    if (['nabung', 'depo', 'deposit'].includes(cmd)) {
      const rawAmt = (args[0] || 'all').toLowerCase()
      if (player.gold <= 0) {
        return m.reply('Hmph! Dompetmu kosong melompong gitu, mau nabung angin?! 😤💸')
      }

      const spaceLeft = Math.max(0, bankCap - player.bank)
      if (spaceLeft <= 0) {
        return m.reply(
          `🏦 *KAPASITAS BANK PENUH*\n\n` +
          `Brankas Bank kamu udah penuh (*${formatGold(bankCap)}*) tahu!\n` +
          `Naikkan Level Adventurer kamu biar kapasitas Bank makin besar! 😤`
        )
      }

      let amount = 0
      if (rawAmt === 'all' || rawAmt === 'semua') {
        amount = player.gold
      } else if (rawAmt === 'half' || rawAmt === 'setengah') {
        amount = Math.floor(player.gold / 2)
      } else {
        amount = parseInt(rawAmt.replace(/\D/g, ''), 10) || 0
      }

      amount = Math.min(amount, player.gold, spaceLeft)
      if (amount <= 0) {
        return m.reply('Masukkan jumlah Gold yang bener dong! Contoh: *.nabung 5000* atau *.nabung all* 😤')
      }

      const updated = updatePlayer(m.sender, {
        gold: player.gold - amount,
        bank: player.bank + amount
      })

      return m.reply(
        `🏦 *SETOR TUNAI BERHASIL*\n\n` +
        `Bagus! Disimpan di Bank biar nggak dicuri member lain ya! 😤🔒\n\n` +
        formatSection('💳 *Mutasi Rekening*', [
          `📥 *Disimpan:* +${formatGold(amount)}`,
          `🏦 *Saldo Bank:* ${formatGold(updated.bank)} / ${formatGold(bankCap)}`,
          `👛 *Sisa Dompet:* ${formatGold(updated.gold)}`
        ])
      )
    }

    // 2. TARIK TUNAI DARI BANK (.tarik / .wd [jumlah/all])
    if (['tarik', 'wd', 'withdraw'].includes(cmd)) {
      const rawAmt = (args[0] || '').toLowerCase()
      if (!rawAmt) {
        return m.reply('Ketik jumlah yang mau ditarik, baka! Contoh: *.tarik 2000* atau *.tarik all* 😤')
      }

      if (player.bank <= 0) {
        return m.reply('Saldo Bank kamu masih 0 tahu! Nggak ada yang bisa ditarik! 😒')
      }

      let amount = 0
      if (rawAmt === 'all' || rawAmt === 'semua') {
        amount = player.bank
      } else if (rawAmt === 'half' || rawAmt === 'setengah') {
        amount = Math.floor(player.bank / 2)
      } else {
        amount = parseInt(rawAmt.replace(/\D/g, ''), 10) || 0
      }

      amount = Math.min(amount, player.bank)
      if (amount <= 0) {
        return m.reply('Jumlah penarikan nggak valid tahu! 😤')
      }

      const updated = updatePlayer(m.sender, {
        gold: player.gold + amount,
        bank: player.bank - amount
      })

      return m.reply(
        `📤 *TARIK TUNAI BERHASIL*\n\n` +
        `Hati-hati bawa uang banyak di dompet, awas dirampok! 😤💸\n\n` +
        formatSection('💳 *Mutasi Rekening*', [
          `📤 *Ditarik:* +${formatGold(amount)}`,
          `👛 *Saldo Dompet:* ${formatGold(updated.gold)}`,
          `🏦 *Sisa Bank:* ${formatGold(updated.bank)}`
        ])
      )
    }

    // 3. TRANSFER GOLD ANTAR MEMBER (.tf / .transfer @tag [jumlah])
    if (['tf', 'transfer', 'give'].includes(cmd)) {
      const resolvedTarget = await resolveRpgTarget(m, client, { args })
      if (!resolvedTarget) {
        return m.reply('Tag atau reply pesan member tujuan dong! Contoh: *.tf @member 1000* 😤')
      }
      if (resolvedTarget === player.jid || resolvedTarget === m.sender) {
        return m.reply('B-Baka! Ngapain transfer ke diri sendiri?! 😤💢')
      }

      const targetPlayer = getPlayer(resolvedTarget)
      if (!targetPlayer) {
        return m.reply('Member itu belum terdaftar di Guild Adventurer tahu!')
      }

      const targetJid = targetPlayer.jid
      const numArg = args.find((a) => !a.startsWith('@') && /^\d+$/.test(a) && a.length < 10)
      const amount = parseInt(numArg || '0', 10)

      if (!amount || amount < 100) {
        return m.reply('Minimal transfer itu *100 Gold* ya! Contoh: *.tf @member 1000*')
      }

      if (player.gold < amount) {
        return m.reply(`Uang di dompetmu nggak cukup! Dompetmu cuma ada *${formatGold(player.gold)}*!`)
      }

      const tax = Math.floor(amount * 0.03)
      const received = amount - tax

      updatePlayer(m.sender, { gold: player.gold - amount })
      updatePlayer(targetJid, { gold: targetPlayer.gold + received })

      return m.reply(
        `💸 *TRANSFER BERHASIL*\n\n` +
        formatSection('🧾 *Bukti Transfer*', [
          `👤 *Pengirim:* @${m.sender.split('@')[0]}`,
          `🎯 *Penerima:* @${targetJid.split('@')[0]} (${targetPlayer.name})`,
          `🪙 *Nominal:* ${formatGold(amount)} _(Pajak 3%: ${formatGold(tax)})_`,
          `✅ *Diterima:* +${formatGold(received)}`
        ]),
        { mentions: [m.sender, targetJid] }
      )
    }

    // 4. RAMPOK DOMPET MEMBER (.rampok / .rob @tag)
    if (['rampok', 'rob', 'maling'].includes(cmd)) {
      if (!m.isGroup) {
        return m.reply('Dasar nggak jelas! Aksi merampok cuma bisa dilakukan di dalam Grup, baka! 😤💢')
      }

      const resolvedTarget = await resolveRpgTarget(m, client, { args })
      if (!resolvedTarget) {
        return m.reply('Tag atau reply pesan target yang mau kamu rampok! Contoh: *.rampok @member* 🥷')
      }
      if (resolvedTarget === player.jid || resolvedTarget === m.sender) {
        return m.reply('Ngapain ngerampok dompet sendiri sih?! 😤')
      }

      const targetStats = getPlayerStats(resolvedTarget)
      if (!targetStats) {
        return m.reply('Targetmu belum terdaftar sebagai Adventurer di Guild!')
      }
      const targetJid = targetStats.player.jid

      const cd = checkRpgCooldown(m.sender, 'rob', ROB_COOLDOWN)
      if (cd.onCooldown) {
        return sendActionNotice(m, client, {
          title: '⏳ Rampok Cooldown',
          text: `🚓 Penjaga Guild lagi patroli! Sembunyi dulu *${cd.remainingText}* lagi ya!`,
          cmd: `.rampok @${targetJid.split('@')[0]}`,
          buttons: [
            { label: '⛏️ Nambang', id: '.nambang' },
            { label: '🏦 Bank ATM', id: '.bank' }
          ]
        })
      }

      const STAM_COST = 15
      if (player.stamina < STAM_COST) {
        return sendActionNotice(m, client, {
          title: '⚡ Stamina Kurang',
          text: `Stamina kamu kurang (*${player.stamina}/${player.max_stamina}*) buat merampok! Pulihkan dulu pakai *.heal*.`,
          cmd: '.heal energy_drink 1',
          buttons: [
            { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
            { label: '🧪 Menu Heal', id: '.heal' }
          ]
        })
      }

      const targetPlayer = targetStats.player
      if (targetPlayer.gold < 250) {
        return m.reply(
          `Dompet *${targetPlayer.name}* lagi kere banget (cuma ada *${formatGold(targetPlayer.gold)}*)! Cari target lain sana! 😒`
        )
      }

      setRpgCooldown(m.sender, 'rob')
      updatePlayer(m.sender, { stamina: player.stamina - STAM_COST })

      let chance = 0.48
      const notes = []

      if (player.role === 'assassin') {
        chance += 0.20
        notes.push('Pasif Assassin (+20%)')
      }
      if (targetPlayer.role === 'warrior') {
        chance -= 0.15
        notes.push('Pertahanan Warrior (-15%)')
      }
      if (targetStats.activePet && targetStats.activePet.pet_id === 'dog' && targetStats.activePet.hunger > 10) {
        const dogBlock = 0.25 + (targetStats.activePet.level * 0.03)
        chance -= dogBlock
        notes.push(`Anjing Penjaga Lv.${targetStats.activePet.level} (-${Math.round(dogBlock * 100)}%)`)
      }

      chance = Math.max(0.12, Math.min(0.85, chance))
      const isSuccess = Math.random() < chance

      if (isSuccess) {
        const stealRatio = (randomInt(20, 42) / 100)
        const stolenGold = Math.max(100, Math.floor(targetPlayer.gold * stealRatio))

        updatePlayer(m.sender, { gold: player.gold + stolenGold })
        updatePlayer(targetJid, { gold: Math.max(0, targetPlayer.gold - stolenGold) })

        const btn = new Button(client)
          .setTitle('🥷 Perampokan Berhasil')
          .setBody(
            `Srett! @${m.sender.split('@')[0]} berhasil menyergap dan menguras dompet @${targetJid.split('@')[0]}! 😈💸\n\n` +
            formatSection('💰 *Hasil Rampokan*', [
              `🪙 *Dirampas:* +${formatGold(stolenGold)}`,
              `👛 *Sisa Korban:* ${formatGold(targetPlayer.gold - stolenGold)}`,
              notes.length > 0 ? `📊 *Faktor:* ${notes.join(', ')}` : ''
            ])
          )
          .addReply('🏦 Simpan ke Bank', '.nabung all', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        btn.setContextInfo({ mentionedJid: [m.sender, targetJid] })
        return btn.send(m.chat, {
          quoted: m.raw,
          mentions: [m.sender, targetJid],
          contextInfo: { mentionedJid: [m.sender, targetJid] }
        })
      }

      const fine = Math.min(player.gold, Math.max(200, Math.floor(player.gold * 0.18)))
      const jailUntil = Date.now() + JAIL_DURATION

      updatePlayer(m.sender, {
        gold: Math.max(0, player.gold - fine),
        jail_until: jailUntil
      })
      updatePlayer(targetJid, {
        gold: targetPlayer.gold + fine
      })

      const dogMsg = targetStats.activePet?.pet_id === 'dog'
        ? `🐕 Anjing Penjaga milik @${targetJid.split('@')[0]} langsung menggigit @${m.sender.split('@')[0]}!`
        : `🚨 Patroli Guild memergoki aksi @${m.sender.split('@')[0]} saat hendak mencopet @${targetJid.split('@')[0]}!`

      return m.reply(
        `🚔 *PERAMPOKAN GAGAL*\n\n` +
        `${dogMsg}\n\n` +
        formatSection('⚖️ *Hukuman Guild*', [
          `💸 *Denda:* -${formatGold(fine)} (diserahkan ke korban)`,
          `⛓️ *Penjara:* 3 Menit`
        ]),
        { mentions: [m.sender, targetJid] }
      )
    }

    // 5. DASHBOARD BANK & ATM GUILD (.bank / .atm)
    const capPct = Math.min(100, Math.round((player.bank / Math.max(1, bankCap)) * 100))
    const body =
      `Mau setor atau tarik uang, *${player.name}*? Jangan simpan banyak uang di dompet kalau nggak mau dirampok member lain ya! 😤🏦\n\n` +
      formatSection('💳 *Saldo Rekening*', [
        `👛 *Dompet:* ${formatGold(player.gold)} _(Rawan dirampok)_`,
        `🏦 *Bank ATM:* ${formatGold(player.bank)} / ${formatGold(bankCap)} (${capPct}%)`
      ]) +
      `\n\n` +
      formatSection('📜 *Perintah Transaksi*', [
        `\`.nabung [jumlah/all]\` — Setor ke Bank`,
        `\`.tarik [jumlah/all]\` — Tarik dari Bank`,
        `\`.tf @tag [jumlah]\` — Transfer Gold`,
        `\`.rampok @tag\` — Curi dompet member`
      ])

    const btn = new Button(client)
      .setTitle('🏦 Bank & ATM Guild')
      .setBody(body)
      .addReply('📥 Nabung Semua', '.nabung all', { icon: 'REVIEW' })
      .addReply('🌓 Nabung Setengah', '.nabung half', { icon: 'REVIEW' })
      .addReply('💸 Tarik 1.000', '.tarik 1000', { icon: 'REVIEW' })
      .addReply('📤 Tarik Semua', '.tarik all', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

// plugins/rpg/start.js

import { Button, Carousel } from '../../lib/messageBuilder.js'
import { CLASSES, formatGold, findItem } from '../../lib/rpg/catalog.js'
import { getPlayer, registerPlayer, getPlayerStats, updatePlayer, addItem, addGoldAndExp } from '../../db/rpg.js'
import { RPG_FOOTER, applyCommandFooter, formatSection, formatLevelUpBanner, resolveRpgTarget } from '../../lib/rpg/combat.js'
import { renderProfileCard, renderGuildCard, renderClassBanner } from '../../lib/rpg/card.js'

export default {
  command: 'rpg',
  alias: ['guild', 'adventure', 'daftar', 'register', 'pilihclass', 'ganticlass'],
  category: 'rpg',
  description: 'Menu utama RPG Hybrid, pendaftaran Adventurer, & pemilihan Class',

  async execute(m, { client, args }) {
    const sub = (args[0] || '').toLowerCase()
    const isDirectRegister = ['daftar', 'register', 'pilihclass'].includes(m.command)
    const isChangeClass = m.command === 'ganticlass' || sub === 'ganticlass'

    // 0. FITUR KHUSUS OWNER (.rpg givegold / giveitem / addexp)
    if (m.isOwner && ['givegold', 'giveitem', 'addexp'].includes(sub)) {
      const resolvedTarget = await resolveRpgTarget(m, client, { fallbackSelf: true, args: args.slice(1) })
      const targetPlayer = getPlayer(resolvedTarget)
      if (!targetPlayer) {
        return m.reply('Hmph! Targetnya belum terdaftar di Guild Adventurer tahu! 😤')
      }
      const targetJid = targetPlayer.jid

      if (sub === 'givegold') {
        const amt = parseInt(args.find((a) => /^\d+$/.test(a)) || '10000', 10)
        const updated = updatePlayer(targetJid, { gold: targetPlayer.gold + amt })
        return m.reply(
          `👑 *OWNER GRANT*\n\n` +
          formatSection('🪙 *Tambahan Gold*', [
            `*Penerima:* ${updated.name}`,
            `*Jumlah:* +${formatGold(amt)}`,
            `*Dompet Sekarang:* ${formatGold(updated.gold)}`
          ])
        )
      }

      if (sub === 'addexp') {
        const amt = parseInt(args.find((a) => /^\d+$/.test(a)) || '1000', 10)
        const res = addGoldAndExp(targetJid, 0, amt)
        return m.reply(
          `👑 *OWNER GRANT*\n\n` +
          formatSection('✨ *Tambahan EXP*', [
            `*Penerima:* ${res.player.name}`,
            `*Jumlah:* +${amt} EXP`,
            `*Level:* Lv.${res.player.level}`
          ]) +
          formatLevelUpBanner(res)
        )
      }

      if (sub === 'giveitem') {
        const nonTagArgs = args.slice(1).filter((a) => !a.startsWith('@'))
        const itemObj = findItem(nonTagArgs[0])
        const qty = parseInt(nonTagArgs[1] || '1', 10) || 1
        if (!itemObj) return m.reply('Ugh! Item itu nggak ada di katalog Guild, baka! 😤')
        addItem(targetJid, itemObj.id, qty)
        return m.reply(
          `👑 *OWNER GRANT*\n\n` +
          formatSection('🎁 *Item Diberikan*', [
            `*Penerima:* ${targetPlayer.name}`,
            `*Item:* ${itemObj.emoji} ${itemObj.name} x${qty}`
          ])
        )
      }
    }

    // 1. GANTI CLASS (.ganticlass)
    if (isChangeClass) {
      const player = getPlayer(m.sender)
      if (!player) {
        return m.reply('Hmph! Daftar dulu pakai *.daftar* sebelum minta ganti Class, baka! 😤💢')
      }

      const targetRole = (m.command === 'ganticlass' ? args[0] : args[1])?.toLowerCase()
      const CHANGE_COST = 2500

      if (!targetRole || !CLASSES[targetRole]) {
        const btn = new Button(client)
          .setTitle('🔄 Ganti Class Adventurer')
          .setBody(
            `Mau pindah haluan ya? Hmph, oke deh! Tapi ada biayanya ya, jangan harap gratis! 😤\n\n` +
            formatSection('📋 *Info Re-Class*', [
              `*Class Saat Ini:* ${CLASSES[player.role].emoji} ${CLASSES[player.role].name}`,
              `*Biaya Pindah:* ${formatGold(CHANGE_COST)}`,
              `*Level Kamu:* Lv.${player.level} _(Stat otomatis disesuaikan)_`
            ])
          )
          .addReply('🛡️ Warrior', '.ganticlass warrior', { icon: 'REVIEW' })
          .addReply('🗡️ Assassin', '.ganticlass assassin', { icon: 'REVIEW' })
          .addReply('🔮 Mage', '.ganticlass mage', { icon: 'REVIEW' })
          .addReply('🏹 Archer', '.ganticlass archer', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      if (player.role === targetRole) {
        return m.reply(`B-Baka! Kamu kan emang udah jadi *${CLASSES[targetRole].name}*! Jangan buang waktuku! 😤💢`)
      }

      if (player.gold < CHANGE_COST) {
        return m.reply(
          `Uang di dompetmu kurang tahu! 😤💸\n\n` +
          formatSection('💰 *Rincian Biaya*', [
            `*Dibutuhkan:* ${formatGold(CHANGE_COST)}`,
            `*Dompet Kamu:* ${formatGold(player.gold)}`
          ])
        )
      }

      const cls = CLASSES[targetRole]
      const lvlGain = Math.max(0, player.level - 1)
      const newMaxHp = cls.base.hp + (cls.growth.hp * lvlGain)
      const newMaxStam = cls.base.stamina + (cls.growth.stamina * lvlGain)
      const newAtk = cls.base.atk + (cls.growth.atk * lvlGain)
      const newDef = cls.base.def + (cls.growth.def * lvlGain)

      updatePlayer(m.sender, {
        role: cls.id,
        gold: player.gold - CHANGE_COST,
        max_hp: newMaxHp,
        hp: Math.min(player.hp, newMaxHp),
        max_stamina: newMaxStam,
        stamina: Math.min(player.stamina, newMaxStam),
        atk: newAtk,
        def: newDef,
        crit: cls.base.crit
      })

      return m.reply(
        `✨ *RE-CLASS BERHASIL*\n\n` +
        `Hmph, udah aku ubah tuh Class kamu! Jangan nyesel ya, baka! 😤✨\n\n` +
        formatSection('🎭 *Class Baru*', [
          `*Class:* ${cls.emoji} ${cls.name} (${cls.title})`,
          `*Biaya:* -${formatGold(CHANGE_COST)}`,
          `*Skill:* ${cls.skill.name}`,
          `*Pasif:* ${cls.passiveDesc}`
        ])
      )
    }

    // 2. PENDAFTARAN ADVENTURER & PILIH CLASS (.daftar / .rpg class)
    if (isDirectRegister || sub === 'daftar' || sub === 'class') {
      const existing = getPlayer(m.sender)
      const chosenRole = isDirectRegister ? sub : (args[1] || '').toLowerCase()

      if (existing && chosenRole && CLASSES[chosenRole]) {
        return m.reply(
          `Kamu udah terdaftar sebagai *${CLASSES[existing.role].emoji} ${CLASSES[existing.role].name}* (Lv.${existing.level}) tahu!\n` +
          `Kalau mau pindah Class, pakai perintah *.ganticlass* ya! 😤`
        )
      }

      if (!existing && CLASSES[chosenRole]) {
        const cleanName = (m.pushName || 'Adventurer').replace(/[^\w\s-]/g, '').trim() || 'Adventurer'
        registerPlayer(m.sender, cleanName, chosenRole)
        const stats = getPlayerStats(m.sender)
        const cls = stats.classInfo

        const cardBuffer = await renderProfileCard(stats).catch(() => null)
        const caption =
          `H-hmph! Selamat datang di Guild Adventurer, *${stats.player.name}*! Jangan mati konyol di luar sana ya, baka! 😤✨\n\n` +
          formatSection('🪪 *Status Awal Karakter*', [
            `*Class:* ${cls.emoji} ${cls.name} (${cls.title})`,
            `*HP:* ${stats.player.hp}/${stats.totalMaxHp} ❤️`,
            `*Stamina:* ${stats.player.stamina}/${stats.player.max_stamina} ⚡`,
            `*ATK / DEF:* ${stats.totalAtk} / ${stats.totalDef} (Crit ${stats.critRate}%)`,
            `*Skill:* ${cls.skill.name}`,
            `*Pasif:* ${cls.passiveDesc}`
          ]) +
          `\n\n` +
          formatSection('🎁 *Starter Pack Diterima*', [
            `🪙 *Modal Awal:* 1.000 Gold`,
            `🪵 *Equipment:* Full Set Alat & Senjata Kayu`,
            `🧪 *Suplai:* 5x HP Potion & 3x Energy Elixir`,
            `🪱 *Lainnya:* 15x Umpan Pancing & 1x Common Crate`
          ])

        const btn = new Button(client)
          .setTitle('🎉 Pendaftaran Guild Berhasil')
          .setBody(caption)
          .addReply('⛏️ Mulai Nambang', '.nambang', { icon: 'REVIEW' })
          .addReply('🎣 Mulai Mancing', '.mancing', { icon: 'REVIEW' })
          .addReply('🏹 Berburu', '.berburu', { icon: 'REVIEW' })
          .addReply('⚔️ Dungeon', '.dungeon', { icon: 'REVIEW' })
          .addReply('📦 Buka Crate', '.open common 1', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        if (cardBuffer) {
          btn.setImage(cardBuffer)
        }

        return btn.send(m.chat, { quoted: m.raw })
      }

      // Tampilkan Carousel 4 Class
      try {
        const carousel = new Carousel(client)
          .setBody(
            `🏰 *Pilih Class Adventurer Kamu!*\n\n` +
            `Geser kartu di bawah buat lihat atribut, skill, dan bonus pasif masing-masing Class sebelum mendaftar~ 😤✨`
          )
          .setFooter(RPG_FOOTER)

        const cards = []
        for (const cls of Object.values(CLASSES)) {
          const bannerMedia = await renderClassBanner(cls).catch(() => cls.banner)
          const card = await new Button(client)
            .setTitle(`${cls.emoji} ${cls.name} — ${cls.title}`)
            .setBody(
              `${cls.desc}\n\n` +
              formatSection('📊 *Atribut Dasar*', [
                `❤️ *HP:* ${cls.base.hp}  •  ⚡ *Stamina:* ${cls.base.stamina}`,
                `⚔️ *ATK:* ${cls.base.atk}  •  🛡️ *DEF:* ${cls.base.def}  •  💥 *Crit:* ${cls.base.crit}%`
              ]) +
              `\n\n` +
              formatSection(`🔥 *Skill: ${cls.skill.name}*`, [
                cls.skill.desc,
                `*Pasif:* ${cls.passiveDesc}`
              ])
            )
            .setFooter(`Ketik: .daftar ${cls.id}`)
            .setImage(bannerMedia)
            .addReply(`${cls.emoji} Pilih ${cls.name}`, `.daftar ${cls.id}`, { icon: 'REVIEW' })
            .toCard()

          cards.push(card)
        }

        carousel.addCard(cards)
        return carousel.send(m.chat, { quoted: m.raw })
      } catch {
        const btn = new Button(client)
          .setTitle('🏰 Pilih Class Adventurer')
          .setBody(
            `Pilih salah satu Class di bawah ini untuk memulai petualanganmu!\n\n` +
            formatSection('🎭 *Pilihan Class*', [
              `🛡️ *Warrior* — HP/DEF tebal, alat awet +25%, anti-rampok`,
              `🗡️ *Assassin* — Crit tinggi, +20% sukses rampok & +15% Gold`,
              `🔮 *Mage* — Damage tembus DEF, Potion +35% & diskon Repair`,
              `🏹 *Archer* — Lifesteal skill, +30% hasil berburu/mancing/nambang`
            ])
          )
          .addReply('🛡️ Pilih Warrior', '.daftar warrior', { icon: 'REVIEW' })
          .addReply('🗡️ Pilih Assassin', '.daftar assassin', { icon: 'REVIEW' })
          .addReply('🔮 Pilih Mage', '.daftar mage', { icon: 'REVIEW' })
          .addReply('🏹 Pilih Archer', '.daftar archer', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }
    }

    // 3. MENU UTAMA GUILD ADVENTURER (.rpg / .guild)
    const stats = getPlayerStats(m.sender)
    const guildBanner = await renderGuildCard(stats, m.pushName || 'Adventurer').catch(() => null)

    const introLine = stats
      ? `Hmph! Mau ngapain lagi ke Guild hari ini, *${stats.player.name}*? Pilih menu di bawah atau ketik perintahnya langsung ya, baka! 😤✨`
      : `H-eh @${m.sender.split('@')[0]}! Kamu belum terdaftar di Guild! Klik *✨ Daftar Sekarang* atau ketik *.daftar* buat mulai petualanganmu! 😤💢`

    const bodyText =
      `${introLine}\n\n` +
      formatSection('👤 *Karakter & Progres*', [
        `*.daftar* / *.ganticlass* — Buat & ganti Class`,
        `*.profile* / *.inv* / *.alat* — Status, tas & gear`,
        `*.quest* — Misi harian berhadiah Crate`,
        `*.rebirth* — Evolusi Class Tier 2`
      ]) +
      `\n\n` +
      formatSection('⛏️ *Peta, Grinding & Eksplorasi*', [
        `*.map* / *.pindah* — Peta Nusantara & pindah wilayah`,
        `*.ekspedisi* / *.gali* — Jelajah & gali harta karun 3x3`,
        `*.npc* / *.penjaga* — Merchant lokal & Boss Penjaga Map`,
        `*.nambang* / *.mancing* — Tambang & pancing`,
        `*.berburu* / *.nebang* — Buru hewan & kayu`,
        `*.kebun* / *.tanam* / *.panen* — Kebun herbal`,
        `*.kerja* / *.daily* / *.weekly* — Upah & suplai`
      ]) +
      `\n\n` +
      formatSection('🛒 *Ekonomi, Toko & Bengkel*', [
        `*.bank* / *.nabung* / *.tarik* — Brankas ATM`,
        `*.tf @tag* / *.rampok @tag* — Transfer & copet`,
        `*.shop* / *.buy* / *.sell* — Pasar & bibit`,
        `*.open* / *.craft* — Buka Crate & Alkimia`,
        `*.upgrade* / *.tempa* / *.repair* — Kelola alat`,
        `*.heal* / *.pet* — Pulih diri & peliharaan`
      ]) +
      `\n\n` +
      formatSection('⚔️ *Arena Tempur*', [
        `*.dungeon* — Solo Dungeon 5 lantai`,
        `*.raid* — World Boss Raid satu grup`,
        `*.serang* / *.skill* — Aksi saat pertarungan`,
        `*.duel @tag* / *.toprpg* — Duel PvP & ranking`
      ]) +
      `\n\n` +
      formatSection('🎰 *Kasino & Mini-Game*', [
        `*.casino* / *.slot* — Slot 3x3 (CD 15 detik)`,
        `*.mines* — Mines 4x4 buka berlian & Cashout`,
        `*.cf* / *.dadu* — Coinflip & Dadu (Solo/PvP)`,
        `*.suit* — Suit Batu-Gunting-Kertas (Solo/PvP DM)`,
        `*.bj* — Blackjack 21 lawan Dealer`
      ])

    const btn = new Button(client)
      .setTitle('🏰 Adventurer Guild')
      .setBody(bodyText)

    if (guildBanner) {
      btn.setImage(guildBanner)
    }

    btn.addSelection('📜 Buka Menu RPG')
      .makeSection('👤 Karakter & Progres', 'Profil')
      .makeRow('', '🪪 Kartu Profil', 'Status & kartu karakter (.profile)', '.profile')
      .makeRow('', '📜 Misi Harian', '3 Quest harian + Rare Crate (.quest)', '.quest')
      .makeRow('', '🌟 Rebirth Class', 'Evolusi Tier 2 & bonus stat (.rebirth)', '.rebirth')
      .makeRow('', '🎒 Isi Tas', 'Material, obat, bibit & crate (.inv)', '.inv')
      .makeRow('', '🔧 Peralatan', 'Cek tier & durability alat (.alat)', '.alat')
      .makeSection('⛏️ Peta, Eksplorasi & Grinding', 'Bahan')
      .makeRow('', '🗺️ Peta Dunia', 'Atlas Nusantara & pindah map instan (.map)', '.map')
      .makeRow('', '🧭 Ekspedisi Map', 'Jelajah area untuk loot eksklusif (.ekspedisi)', '.ekspedisi')
      .makeRow('', '⛏️ Gali Harta 3x3', 'Gali harta karun ala Mines di tiap map (.gali)', '.gali')
      .makeRow('', '🏪 NPC Wilayah', 'Pedagang & barter eksklusif map ini (.npc)', '.npc')
      .makeRow('', '👹 Penjaga Map', 'Lawan Boss wilayah & buka akses map (.penjaga)', '.penjaga')
      .makeRow('', '⛏️ Menambang', 'Tambang batu, besi, berlian, mythril (.nambang)', '.nambang')
      .makeRow('', '🎣 Memancing', 'Pancing ikan hingga paus emas (.mancing)', '.mancing')
      .makeRow('', '🏹 Berburu', 'Buru hewan liar & sisik naga (.berburu)', '.berburu')
      .makeRow('', '🪓 Menebang', 'Tebang kayu hutan untuk upgrade (.nebang)', '.nebang')
      .makeRow('', '🌾 Kebun Herbal', 'Tanam bibit & panen bahan Alkimia (.kebun)', '.kebun')
      .makeRow('', '🎁 Klaim Harian', 'Ambil suplai harian Guild (.daily)', '.daily')
      .makeSection('🛒 Ekonomi, Bengkel & Pet', 'Fasilitas')
      .makeRow('', '🏦 Bank & ATM', 'Amankan Gold dari perampok (.bank)', '.bank')
      .makeRow('', '🛒 Toko Guild', 'Beli potion, bibit & crate (.shop)', '.shop')
      .makeRow('', '🧪 Craft & Alkimia', 'Masak steak & racik ramuan (.craft)', '.craft')
      .makeRow('', '📦 Buka Crate', 'Gacha peti harta karun (.open)', '.open')
      .makeRow('', '🐾 Kandang Pet', 'Adopsi & rawat peliharaan (.pet)', '.pet')
      .makeSection('⚔️ Tempur, PvP & Kasino', 'Arena')
      .makeRow('', '🏰 Masuk Dungeon', 'Pertarungan turn-based 5 lantai (.dungeon)', '.dungeon')
      .makeRow('', '🐲 World Boss Raid', 'Keroyokan lawan Boss di grup (.raid)', '.raid')
      .makeRow('', '🏆 Leaderboard', 'Peringkat Adventurer terkuat (.toprpg)', '.toprpg')
      .makeRow('', '🎰 Kasino, Mines & Suit', 'Slot, Mines 4x4, Coinflip, Dadu, Suit, BJ (.casino)', '.casino')

    if (!stats) {
      btn.addReply('✨ Daftar Sekarang', '.daftar', { icon: 'REVIEW' })
    } else {
      btn.addReply('🗺️ Peta Dunia', '.map', { icon: 'REVIEW' })
      btn.addReply('🧭 Ekspedisi', '.ekspedisi', { icon: 'REVIEW' })
      btn.addReply('📜 Misi Harian', '.quest', { icon: 'REVIEW' })
      btn.addReply('🎰 Kasino', '.casino', { icon: 'REVIEW' })
    }
    applyCommandFooter(btn)

    if (!stats) {
      btn.setContextInfo({ mentionedJid: [m.sender] })
    }

    return btn.send(m.chat, {
      quoted: m.raw,
      ...(!stats ? { mentions: [m.sender], contextInfo: { mentionedJid: [m.sender] } } : {})
    })
  }
}

// plugins/rpg/pet.js

import { Button } from '../../lib/messageBuilder.js'
import { PETS, formatGold } from '../../lib/rpg/catalog.js'
import {
  getPets,
  getPet,
  upsertPet,
  updatePlayer,
  getItemCount,
  addItem
} from '../../db/rpg.js'
import { applyCommandFooter, ensurePlayer, formatSection } from '../../lib/rpg/combat.js'

const PET_ALIASES = {
  dog: 'dog',
  anjing: 'dog',
  guard: 'dog',
  fox: 'fox',
  rubah: 'fox',
  dragon: 'dragon',
  naga: 'dragon'
}

export default {
  command: 'pet',
  alias: ['peliharaan', 'adopt', 'adopsi', 'feed', 'kasihmakan'],
  category: 'rpg',
  description: 'Kandang Pet Adventurer: Adopsi Anjing/Rubah/Naga, Beri Makan, & Pilih Pet Aktif',

  async execute(m, { client, args }) {
    const cmd = m.command
    const sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, client)
    if (!stats) return

    const { player, activePet } = stats

    // 1. ADOPSI PET BARU (.adopt [dog/fox/dragon] atau .pet adopt [id])
    if (['adopt', 'adopsi'].includes(cmd) || sub === 'adopt') {
      const rawPet = ['adopt', 'adopsi'].includes(cmd) ? sub : (args[1] || '').toLowerCase()
      const petId = PET_ALIASES[rawPet]
      const petMeta = PETS[petId]

      if (!petMeta) {
        const btn = new Button(client)
          .setTitle('🐾 Adopsi Peliharaan Guild')
          .setBody(
            `Pilih peliharaan setia buat nemenin petualanganmu! Jangan lupa dikasih makan nanti ya! 😤🐾\n\n` +
            formatSection(`🐕 *Anjing Penjaga — ${formatGold(PETS.dog.cost)}*`, [PETS.dog.desc]) +
            `\n\n` +
            formatSection(`🦊 *Rubah Hoki — ${formatGold(PETS.fox.cost)}*`, [PETS.fox.desc]) +
            `\n\n` +
            formatSection(`🐉 *Bayi Naga — ${formatGold(PETS.dragon.cost)}*`, [PETS.dragon.desc])
          )
          .addReply('🐕 Adopsi Anjing', '.adopt dog', { icon: 'REVIEW' })
          .addReply('🦊 Adopsi Rubah', '.adopt fox', { icon: 'REVIEW' })
          .addReply('🐉 Adopsi Naga', '.adopt dragon', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      const existing = getPet(m.sender, petId)
      if (existing) {
        updatePlayer(m.sender, { active_pet: petId })
        return m.reply(`Kamu udah punya *${petMeta.emoji} ${petMeta.name}* (Lv.${existing.level})! Sekarang dia dijadikan *Pet Aktif* kamu! 🐾`)
      }

      if (player.gold < petMeta.cost) {
        return m.reply(
          `💸 Dompetmu kurang buat adopsi *${petMeta.emoji} ${petMeta.name}*!\n` +
          `Butuh *${formatGold(petMeta.cost)}*, dompetmu cuma ada *${formatGold(player.gold)}*.`
        )
      }

      updatePlayer(m.sender, {
        gold: player.gold - petMeta.cost,
        active_pet: petId
      })
      upsertPet(m.sender, petId, 1, 0, 100)

      return m.reply(
        `🎉 *ADOPSI PET BERHASIL*\n\n` +
        `Hmph, dirawat baik-baik ya peliharaan barumu! Jangan sampai kelaparan! 😤🐾\n\n` +
        formatSection('🐾 *Partner Baru*', [
          `*Pet:* ${petMeta.emoji} ${petMeta.name}`,
          `*Biaya:* -${formatGold(petMeta.cost)}`,
          `*Pasif:* ${petMeta.desc}`
        ])
      )
    }

    // 2. BERI MAKAN PET (.feed / .kasihmakan)
    if (['feed', 'kasihmakan'].includes(cmd) || sub === 'feed') {
      if (!activePet) {
        return m.reply('Kamu belum punya Pet yang aktif tahu! Adopsi dulu pakai *.adopt*! 😤')
      }

      const foodCount = getItemCount(m.sender, 'pet_food')
      if (foodCount <= 0) {
        const btn = new Button(client)
          .setTitle('🦴 Makanan Pet Habis')
          .setBody(`Stok *Makanan Pet* di tasmu kosong tuh! Beli dulu sana di Toko Guild, kasihan Pet-nya kelaparan! 😤`)
          .addReply('🦴 Beli 5 Makanan Pet', '.buy pet_food 5', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }

      const petMeta = PETS[activePet.pet_id]
      addItem(m.sender, 'pet_food', -1)

      const newHunger = Math.min(100, activePet.hunger + 40)
      let newExp = activePet.exp + 45
      let newLevel = activePet.level
      const expNeeded = newLevel * 100
      let leveledUp = false

      if (newExp >= expNeeded) {
        newExp -= expNeeded
        newLevel += 1
        leveledUp = true
      }

      upsertPet(m.sender, activePet.pet_id, newLevel, newExp, newHunger)

      return m.reply(
        `🦴 *PET KENYANG*\n\n` +
        formatSection(`${petMeta.emoji} *${petMeta.name}*`, [
          `*Kekenyangan:* ${activePet.hunger}% ➔ *${newHunger}%*`,
          `*EXP Pet:* ${newExp}/${newLevel * 100} EXP`,
          leveledUp ? `🎉 *Level Up!* Naik ke *Level ${newLevel}*!` : ''
        ])
      )
    }

    // 3. GANTI PET AKTIF (.pet select [dog/fox/dragon])
    if (sub === 'select' || sub === 'pilih') {
      const petId = PET_ALIASES[(args[1] || '').toLowerCase()]
      if (!petId) return m.reply('Pilih Pet yang mau diaktifkan: *.pet select [dog/fox/dragon]*')

      const owned = getPet(m.sender, petId)
      if (!owned) {
        return m.reply(`Kamu belum mengadopsi *${PETS[petId].emoji} ${PETS[petId].name}*! Ketik *.adopt ${petId}* dulu.`)
      }

      updatePlayer(m.sender, { active_pet: petId })
      return m.reply(`🐾 *${PETS[petId].emoji} ${PETS[petId].name}* (Lv.${owned.level}) sekarang mendampingimu sebagai Pet Aktif!`)
    }

    // 4. TAMPILAN KANDANG PET (.pet)
    const ownedPets = getPets(m.sender)
    const foodOwned = getItemCount(m.sender, 'pet_food')

    const ownedSections = ownedPets.length > 0
      ? ownedPets.map((p) => {
          const meta = PETS[p.pet_id]
          const isCurrent = player.active_pet === p.pet_id
          return formatSection(`${meta.emoji} *${meta.name} Lv.${p.level}*${isCurrent ? ' _(Aktif)_' : ''}`, [
            `*Peran:* ${meta.role}`,
            `*Kekenyangan:* ${p.hunger}%`,
            `*EXP:* ${p.exp}/${p.level * 100}`
          ])
        })
      : [formatSection('🐾 *Koleksi Pet*', ['_Belum punya Pet! Adopsi lewat tombol di bawah._'])]

    const catalogRows = Object.values(PETS).map(
      (p) => `${p.emoji} *${p.name}* (${formatGold(p.cost)}) — ${p.role}`
    )

    const body =
      `Jangan lupa kasih makan Pet-nya ya, kalau kekenyangan di bawah 10% efek pasifnya mati lho! 😤🐾\n\n` +
      `🦴 *Stok Makanan Pet:* ${foodOwned}x\n\n` +
      ownedSections.join('\n\n') +
      `\n\n` +
      formatSection('📋 *Daftar Adopsi Pet*', catalogRows)

    const btn = new Button(client)
      .setTitle(`🐾 Kandang Pet — ${player.name}`)
      .setBody(body)

    if (activePet) {
      btn.addReply('🦴 Beri Makan', '.feed', { icon: 'REVIEW' })
    }
    for (const p of ownedPets) {
      if (p.pet_id !== player.active_pet) {
        btn.addReply(`${PETS[p.pet_id].emoji} Pakai ${PETS[p.pet_id].name}`, `.pet select ${p.pet_id}`, { icon: 'REVIEW' })
      }
    }
    if (!ownedPets.some((p) => p.pet_id === 'dog')) btn.addReply('🐕 Adopsi Anjing', '.adopt dog', { icon: 'REVIEW' })
    if (!ownedPets.some((p) => p.pet_id === 'fox')) btn.addReply('🦊 Adopsi Rubah', '.adopt fox', { icon: 'REVIEW' })
    if (!ownedPets.some((p) => p.pet_id === 'dragon')) btn.addReply('🐉 Adopsi Naga', '.adopt dragon', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

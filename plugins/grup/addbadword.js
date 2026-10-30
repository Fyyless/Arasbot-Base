// plugins/grup/addbadword.js

import { addCustomBadword, getGroupBadwords } from '../../db/badword.js'

export default {
  command: 'addbadword',
  alias: ['tambahbadword', '+badword'],
  category: 'grup',
  description: `> Menambahkan kata terlarang (badword) ke daftar grup.

contoh penggunaan:
> \`.addbadword toxic\`
> \`.addbadword kata1, kata2, kata3\``,
  help: '<kata>',
  onlyGroup: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { args }) {
    const raw = args.join(' ').trim()
    if (!raw) {
      return m.reply(
        'Hmph... masukkan kata yang mau didaftarkan ya! 💢\n\n' +
        `Contoh:\n> *${m.prefix}addbadword anjing*\n> *${m.prefix}addbadword toxic, noob*`
      )
    }

    // Mendukung pemisahan koma atau baris
    const words = raw
      .split(/[,|\n]+/)
      .map((w) => w.trim().toLowerCase())
      .filter((w) => w.length > 0)

    if (!words.length) {
      return m.reply('Hmph... kata yang kamu masukkan tidak valid 💢')
    }

    const added = []
    const already = []

    for (const word of words) {
      if (addCustomBadword(m.chat, word)) {
        added.push(word)
      } else {
        already.push(word)
      }
    }

    const totalWords = getGroupBadwords(m.chat).length

    if (added.length === 1 && already.length === 0) {
      return m.reply(
        `Hmph... kata terlarang *${added[0]}* berhasil didaftarkan di grup ini 😤📝\n\n` +
        `Total kata terlarang grup: *${totalWords}*\n` +
        `Pastikan fitur badword aktif (*${m.prefix}on badword* / *badwordv2* / *badwordv3*) 💢`
      )
    }

    if (added.length === 0 && already.length > 0) {
      return m.reply(
        `E-eh? Kata *${already.join(', ')}* memang sudah terdaftar di grup ini kok 😒💢`
      )
    }

    let response = `Hmph... pembaruan kata terlarang selesai 😤📋\n\n`
    if (added.length) {
      response += `✅ *Berhasil ditambahkan:* ${added.join(', ')}\n`
    }
    if (already.length) {
      response += `ℹ️ *Sudah ada sebelumnya:* ${already.join(', ')}\n`
    }
    response += `\nTotal kata terlarang grup: *${totalWords}*\n`
    response += `Ketik *${m.prefix}badword* untuk melihat semua kata terdaftar 💢`

    return m.reply(response)
  }
}


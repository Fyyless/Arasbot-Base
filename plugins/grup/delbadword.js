// plugins/grup/delbadword.js

import { removeCustomBadword, getGroupBadwords } from '../../db/badword.js'

export default {
  command: 'delbadword',
  alias: ['deletebadword', 'hapusbadword', '-badword'],
  category: 'grup',
  description: `> Menghapus kata terlarang (badword) dari daftar grup.

contoh penggunaan:
> \`.delbadword toxic\`
> \`.delbadword kata1, kata2\``,
  help: '<kata>',
  onlyGroup: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { args }) {
    const raw = args.join(' ').trim()
    if (!raw) {
      return m.reply(
        'Hmph... masukkan kata yang mau dihapus ya! 💢\n\n' +
        `Contoh:\n> *${m.prefix}delbadword anjing*\n> *${m.prefix}delbadword toxic, noob*`
      )
    }

    const words = raw
      .split(/[,|\n]+/)
      .map((w) => w.trim().toLowerCase())
      .filter((w) => w.length > 0)

    if (!words.length) {
      return m.reply('Hmph... kata yang kamu masukkan tidak valid 💢')
    }

    const removed = []
    const notFound = []

    for (const word of words) {
      if (removeCustomBadword(m.chat, word)) {
        removed.push(word)
      } else {
        notFound.push(word)
      }
    }

    const remainingWords = getGroupBadwords(m.chat).length

    if (removed.length === 1 && notFound.length === 0) {
      return m.reply(
        `Hmph... kata terlarang *${removed[0]}* berhasil dihapus dari grup ini 😤🗑️\n\n` +
        `Sisa kata terlarang: *${remainingWords}*`
      )
    }

    if (removed.length === 0 && notFound.length > 0) {
      return m.reply(
        `E-eh? Kata *${notFound.join(', ')}* memang tidak ada di daftar badword grup ini kok 😵‍💫\n\n` +
        `Cek daftar kata dengan *${m.prefix}badword* ya! 💢`
      )
    }

    let response = `Hmph... penghapusan kata terlarang selesai 😤🗑️\n\n`
    if (removed.length) {
      response += `🗑️ *Berhasil dihapus:* ${removed.join(', ')}\n`
    }
    if (notFound.length) {
      response += `⚠️ *Tidak ditemukan:* ${notFound.join(', ')}\n`
    }
    response += `\nSisa kata terlarang grup: *${remainingWords}*`

    return m.reply(response)
  }
}


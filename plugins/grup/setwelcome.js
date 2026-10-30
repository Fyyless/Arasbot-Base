// plugins/grup/setwelcome.js

import { setGroupWelcome, getGroupGreeting } from '../../db/group.js'

export default {
  command: 'setwelcome',
  alias: ['customwelcome'],
  category: 'grup',
  description: `> Mengatur teks sambutan (welcome) untuk member baru yang bergabung ke grup.

contoh penggunaan:
> \`.setwelcome Halo @name, selamat datang di @group!\``,
  help: '<teks>',
  onlyGroup: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { args }) {
    const text = args.join(' ').trim()

    if (!text) {
      const greeting = getGroupGreeting(m.chat)
      const current = greeting?.welcome_text
        ? `\n*Teks Saat Ini:*\n${greeting.welcome_text}\n`
        : '\n*Teks Saat Ini:* _Belum diatur_\n'

      return m.reply(
        'Hmph... masukkan teks sambutan yang kamu inginkan ya! 💢\n' +
        current + '\n' +
        'Contoh:\n' +
        `> *${m.prefix}setwelcome Halo @name, selamat datang di grup @group! Jangan lupa baca deskripsi ya: @desc*\n\n` +
        '*Variabel yang bisa digunakan:*\n' +
        '• *@name* → Nama / mention member\n' +
        '• *@group* → Nama grup\n' +
        '• *@desc* → Deskripsi grup\n' +
        '• *@size* → Jumlah member\n' +
        '• *@greeting* → Sapaan (Pagi/Siang/Sore/Malam)\n' +
        '• *@date* → Tanggal masuk\n' +
        '• *@day* → Hari masuk\n' +
        '• *@time* → Jam masuk\n\n' +
        '⚠️ *Ingat:* Nyalakan fiturnya dengan:\n' +
        `• *${m.prefix}on welcome* (Teks + Button)\n` +
        `• *${m.prefix}on welcomeimg* (Gambar + Button)\n` +
        `• *${m.prefix}on welcomevid* (Video + Button)`
      )
    }

    setGroupWelcome(m.chat, text)

    return m.reply(
      'Hmph... teks welcome untuk grup ini berhasil disimpan 😤📝\n\n' +
      `*Teks Welcome:*\n${text}\n\n` +
      '⚠️ *Ingat:* Fitur welcome harus dinyalakan agar aktif:\n' +
      `• *${m.prefix}on welcome* (Teks + Button)\n` +
      `• *${m.prefix}on welcomeimg* (Gambar + Button)\n` +
      `• *${m.prefix}on welcomevid* (Video + Button)`
    )
  }
}


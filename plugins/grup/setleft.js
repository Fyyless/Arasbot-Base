// plugins/grup/setleft.js

import { setGroupLeft, getGroupGreeting } from '../../db/group.js'

export default {
  command: 'setleft',
  alias: ['setgoodbye', 'customleft'],
  category: 'grup',
  description: `> Mengatur teks perpisahan (left/goodbye) saat member keluar dari grup.

contoh penggunaan:
> \`.setleft Selamat tinggal @name, semoga sukses di luar sana!\``,
  help: '<teks>',
  onlyGroup: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { args }) {
    const text = args.join(' ').trim()

    if (!text) {
      const greeting = getGroupGreeting(m.chat)
      const current = greeting?.left_text
        ? `\n*Teks Saat Ini:*\n${greeting.left_text}\n`
        : '\n*Teks Saat Ini:* _Belum diatur_\n'

      return m.reply(
        'Hmph... masukkan teks perpisahan yang kamu inginkan ya! 💢\n' +
        current + '\n' +
        'Contoh:\n' +
        `> *${m.prefix}setleft Selamat tinggal @name, semoga sukses di luar sana!*\n\n` +
        '*Variabel yang bisa digunakan:*\n' +
        '• *@name* → Nama / mention member\n' +
        '• *@group* → Nama grup\n' +
        '• *@desc* → Deskripsi grup\n' +
        '• *@size* → Jumlah member\n' +
        '• *@greeting* → Sapaan (Pagi/Siang/Sore/Malam)\n' +
        '• *@date* → Tanggal keluar\n' +
        '• *@day* → Hari keluar\n' +
        '• *@time* → Jam keluar\n\n' +
        '⚠️ *Ingat:* Nyalakan fiturnya dengan:\n' +
        `• *${m.prefix}on left* (Teks + Button)\n` +
        `• *${m.prefix}on leftimg* (Gambar + Button)\n` +
        `• *${m.prefix}on leftvid* (Video + Button)`
      )
    }

    setGroupLeft(m.chat, text)

    return m.reply(
      'Hmph... teks perpisahan (left) untuk grup ini berhasil disimpan 😤📝\n\n' +
      `*Teks Left:*\n${text}\n\n` +
      '⚠️ *Ingat:* Fitur left harus dinyalakan agar aktif:\n' +
      `• *${m.prefix}on left* (Teks + Button)\n` +
      `• *${m.prefix}on leftimg* (Gambar + Button)\n` +
      `• *${m.prefix}on leftvid* (Video + Button)`
    )
  }
}


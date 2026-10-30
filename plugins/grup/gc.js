// plugins/grup/gc.js

export default {
  command: 'gc',
  alias: ['group', 'grup'],
  category: 'grup',
  description: `> Mengatur status grup (buka / tutup).

*Pilihan Aksi:*
• \`open\` = Membuka grup (semua member bisa chat).
• \`close\` = Menutup grup (hanya admin yang bisa chat).

contoh penggunaan:
> \`.gc open\`
> \`.gc close\``,
  help: '<open/close>',
  onlyGroup: true,
  onlyAdmin: true,
  onlyBotAdmin: true,
  typing: true,

  async execute(m, { sock, args }) {
    const action = args[0]?.trim().toLowerCase()

    if (!action || !['open', 'close', 'buka', 'tutup'].includes(action)) {
      return m.reply(
        `B-Baka! Masukkan status grup yang bener dong! 💢😤\n\n` +
        `*Gunakan format:* \`${m.prefix}${m.command} <open/close>\`\n` +
        `• \`${m.prefix}${m.command} open\` (Buka grup)\n` +
        `• \`${m.prefix}${m.command} close\` (Tutup grup)`
      )
    }

    const isClose = action === 'close' || action === 'tutup'

    try {
      if (sock.group?.setSetting) {
        await sock.group.setSetting(m.chat, 'announcement', isClose)
      } else if (sock.groupSettingUpdate) {
        await sock.groupSettingUpdate(m.chat, isClose ? 'announcement' : 'not_announcement')
      } else {
        throw new Error('Fitur group setting tidak didukung oleh socket.')
      }

      if (isClose) {
        return m.reply(
          `Hmph! Grup resmi DITUTUP! 🔒🤐\n\n` +
          `Mulai sekarang cuma para Admin yang bisa kirim pesan. Kalian member biasa tenang dan istirahat dulu ya, jangan bawel! 😤💤`
        )
      } else {
        return m.reply(
          `Hmph! Grup resmi DIBUKA! 📢🔓\n\n` +
          `Sekarang semua anggota bebas kirim pesan dan ngobrol lagi. Awas aja kalau ada yang bikin rusuh, bakal aku jewer ya! 😤✨`
        )
      }
    } catch (err) {
      console.error('[plugins/grup/gc.js] Gagal ubah status grup:', err)
      return m.reply(
        `Ugh... gagal mengubah status grup! 😣💥\n` +
        `Pastiin aku udah jadi Admin grup dengan hak akses penuh, baka!`
      )
    }
  }
}


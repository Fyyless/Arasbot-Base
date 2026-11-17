// plugins/grup/delete.js

export default {
  command: 'delete',
  alias: ['del', 'hapus'],
  category: 'grup',
  description: `> Menghapus pesan yang di-reply. Admin grup bisa menghapus pesan dari member lain, atau menghapus pesan bot itu sendiri.

*Keterangan Format:*
• Reply pesan yang ingin dihapus lalu ketik \`.delete\` atau \`.del\`.

contoh penggunaan:
> \`.del\` (reply pesan target)
> \`.delete\` (reply pesan target)`,
  help: '(reply pesan)',
  typing: true,

  async execute(m, { client }) {
    if (!m.quoted) {
      return m.reply('B-Baka! Reply pesan yang mau kamu suruh aku hapus dulu dong! 💢😤')
    }

    const target = m.quoted.key
    if (!target?.id) {
      return m.reply('Ugh... aku nggak bisa nemuin ID pesannya! 😣💥')
    }

    const isFromBot = m.quoted.fromMe === true

    // Jika di Private Chat: hanya bisa hapus pesan bot sendiri
    if (!m.isGroup) {
      if (!isFromBot) {
        return m.reply('I-ih... di private chat aku cuma bisa hapus pesan yang aku kirim sendiri tahu! 😤💢')
      }
    } else {
      // Jika di Grup:
      // 1. Jika pesan orang lain: yang manggil command harus Admin atau Owner
      if (!isFromBot && !m.isAdmin && !m.isOwner) {
        return m.reply('Hmph! Sadar diri dong, kamu kan bukan Admin di grup ini! Jangan sok nyuruh-nyuruh aku hapus chat orang lain! 😤💢')
      }

      // 2. Jika pesan orang lain: bot WAJIB jadi Admin grup
      if (!isFromBot && !m.isBotAdmin) {
        return m.reply('Gimana aku mau hapus pesan orang lain kalau aku bukan Admin grup?! Jadiin aku Admin dulu, baka! 💢😤')
      }
    }

    try {
      await client.message.send(m.chat, {
        type: 'revoke',
        target: {
          remoteJid: m.chat,
          id: target.id,
          fromMe: isFromBot,
          participant: isFromBot ? undefined : (target.rawParticipant || target.participant)
        }
      })
    } catch (err) {
      console.error('[delete.js] Gagal hapus pesan:', err)
      return m.reply('Ugh... gagal hapus pesan! Bukan salahku ya: 💥😣 ' + (err?.message || 'unknown error'))
    }
  }
}


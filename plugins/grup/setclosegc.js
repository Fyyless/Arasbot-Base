// plugins/grup/setclosegc.js

import { getGroupSchedule, setGroupCloseSchedule } from '../../db/group.js'

function normalizeTime(input) {
  if (!input) return null
  const clean = input.trim().replace('.', ':')
  const match = clean.match(/^([0-1]?\d|2[0-3]):([0-5]\d)$/)
  if (!match) return null
  const hour = match[1].padStart(2, '0')
  const minute = match[2]
  return `${hour}:${minute}`
}

export default {
  command: 'setclosegc',
  alias: ['closegc', 'settutup'],
  category: 'grup',
  description: `> Mengatur jadwal tutup otomatis grup setiap hari (WIB).

*Keterangan Format:*
• \`<HH:mm>\` = Jam tutup format 24 jam (contoh: 21:00).
• \`off\` = Mematikan jadwal tutup otomatis.

contoh penggunaan:
> \`.setclosegc 21:00\`
> \`.setclosegc off\``,
  help: '<HH:mm/off>',
  onlyGroup: true,
  onlyAdmin: true,
  onlyBotAdmin: true,
  typing: true,

  async execute(m, { args }) {
    const param = args[0]?.trim().toLowerCase()
    const current = getGroupSchedule(m.chat)

    // Jika tanpa argumen, tampilkan status jadwal saat ini
    if (!param) {
      const openStatus = current.open_time ? `\`${current.open_time} WIB\`` : '_Tidak aktif (Off)_'
      const closeStatus = current.close_time ? `\`${current.close_time} WIB\`` : '_Tidak aktif (Off)_'

      return m.reply(
        `I-ih... kepo banget sih! Ini lho jadwal aktif grup kamu:\n` +
        `• Buka: ${openStatus}\n` +
        `• Tutup: ${closeStatus}\n\n` +
        `_Kalau mau kamu ubah, ketik: \`${m.prefix}${m.command} <HH:mm / off>\` baka! 😤_`
      )
    }

    // Mematikan jadwal tutup
    if (['off', 'disable', 'matikan', 'hapus', 'reset'].includes(param)) {
      if (!current.close_time) {
        return m.reply('Hmph! Dari tadi juga jadwal tutup otomatis emang udah mati kok, baka! 😒')
      }

      setGroupCloseSchedule(m.chat, null)
      return m.reply('Hmph! Jadwal tutup otomatis grup ini udah aku matiin ya! Puas? 💤😤')
    }

    // Validasi dan normalisasi jam (misal 9:00 jadi 09:00 atau 21:00)
    const time = normalizeTime(param)
    if (!time) {
      return m.reply(
        `B-Baka! Format jam kamu ngawur tahu! 💢😤\n\n` +
        `Gunakan format 24 jam: \`HH:mm\`\n` +
        `• Contoh: \`${m.prefix}${m.command} 21:00\`\n` +
        `• Atau ketik \`${m.prefix}${m.command} off\` untuk mematikan.`
      )
    }

    setGroupCloseSchedule(m.chat, time)
    return m.reply(
      `Hmph! Jadwal tutup otomatis berhasil diatur ke jam *${time} WIB*! ⏰🔒\n\n` +
      `_Mulai sekarang tiap jam ${time} WIB, aku bakal otomatis ngunci grup biar suasana tenang dan kalian bisa istirahat. Jangan begadang terus bikin aku cemas, baka! 😤💤_`
    )
  }
}


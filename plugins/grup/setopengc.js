// plugins/grup/setopengc.js

import { getGroupSchedule, setGroupOpenSchedule } from '../../db/group.js'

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
  command: 'setopengc',
  alias: ['opengc', 'setbuka'],
  category: 'grup',
  description: `> Mengatur jadwal buka otomatis grup setiap hari (WIB).

*Keterangan Format:*
• \`<HH:mm>\` = Jam buka format 24 jam (contoh: 06:00).
• \`off\` = Mematikan jadwal buka otomatis.

contoh penggunaan:
> \`.setopengc 06:00\`
> \`.setopengc off\``,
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

    // Mematikan jadwal buka
    if (['off', 'disable', 'matikan', 'hapus', 'reset'].includes(param)) {
      if (!current.open_time) {
        return m.reply('Hmph! Dari tadi juga jadwal buka otomatis emang udah mati kok, baka! 😒')
      }

      setGroupOpenSchedule(m.chat, null)
      return m.reply('Hmph! Jadwal buka otomatis grup ini udah aku matiin ya! Puas? 💤😤')
    }

    // Validasi dan normalisasi jam (misal 6:00 jadi 06:00)
    const time = normalizeTime(param)
    if (!time) {
      return m.reply(
        `B-Baka! Format jam kamu ngawur tahu! 💢😤\n\n` +
        `Gunakan format 24 jam: \`HH:mm\`\n` +
        `• Contoh: \`${m.prefix}${m.command} 06:00\`\n` +
        `• Atau ketik \`${m.prefix}${m.command} off\` untuk mematikan.`
      )
    }

    setGroupOpenSchedule(m.chat, time)
    return m.reply(
      `Hmph! Jadwal buka otomatis berhasil diatur ke jam *${time} WIB*! ⏰🔓\n\n` +
      `_Mulai sekarang tiap jam ${time} WIB, aku bakal otomatis ngebuka grup biar kalian bisa ngobrol lagi. Awas aja kalau telat bangun, baka! 😤✨_`
    )
  }
}


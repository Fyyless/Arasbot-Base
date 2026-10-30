// plugins/tools/waktusholat.js

import { getPrayerTimesByCity, getJakartaCurrent } from '../../lib/scheduled.js'

export default {
  command: 'waktusholat',
  alias: ['sholat', 'jadwalsholat', 'adzan'],
  category: 'tools',
  description: 'Menampilkan jadwal waktu sholat hari ini berdasarkan kota (contoh: .waktusholat surabaya).',
  help: '<nama_kota>',
  typing: true,

  async execute(m, { args }) {
    const cityQuery = args.length ? args.join(' ').trim() : 'jakarta'
    const { timeStr } = getJakartaCurrent()

    const schedule = await getPrayerTimesByCity(cityQuery)

    if (!schedule) {
      return m.reply(
        `_Hmph! Kota "${cityQuery}" tidak ditemukan! Coba masukkan nama kota yang lebih jelas ya (contoh: \`${m.prefix}waktusholat bandung\`). 😤💢_`
      )
    }

    const text =
      `🕌 *JADWAL WAKTU SHOLAT HARI INI*\n` +
      `📍 *Wilayah:* \`${schedule.location}\`\n` +
      `📅 *Tanggal:* \`${schedule.date}\`\n` +
      `⏱️ *Jam Sekarang:* \`${timeStr} WIB\`\n\n` +
      `┌─  *Waktu Ibadah* ─\n` +
      `│ 🌌 *Subuh*   : \`${schedule.subuh} WIB\`\n` +
      `│ ☀️ *Dhuha*   : \`${schedule.dhuha} WIB\`\n` +
      `│ 🌤️ *Dzuhur*  : \`${schedule.dzuhur} WIB\`\n` +
      `│ ⛅ *Ashar*   : \`${schedule.ashar} WIB\`\n` +
      `│ 🌇 *Maghrib* : \`${schedule.maghrib} WIB\`\n` +
      `│ 🌙 *Isya*    : \`${schedule.isya} WIB\`\n` +
      `└────────────\n\n` +
      `_B-Bukan berarti aku peduli ya... tapi jangan sampai telat sholat, baka! 😤🕌✨_`

    await m.reply(text)
  }
}

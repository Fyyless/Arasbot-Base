// plugins/grup/antilink.js

export default {
  command: 'antilink',
  alias: ['infoantilink', 'antilinkinfo'],
  category: 'grup',
  description: `> Penjelasan semua fitur antilink.

contoh penggunaan:
> \`.antilink\``,
  help: '',
  onlyGroup: true,
  typing: true,

  async execute(m) {
    let text =
      'Hmph... kamu mau tau soal antilink ya? 😤✨\n\n' +
      'Baiklah... aku jelasin satu-satu. Dengerin yang bener ya 💢\n\n'

    text +=
      '🔗 *ANTILINK — SEMUA LINK*\n' +
      '• *antilink* → hapus pesan kalau ada link\n' +
      '• *antilinkv2* → hapus pesan + kick user\n' +
      '• *antilinkv3* → 3x kirim link masih aman, selebihnya dihapus\n' +
      '• *antilinkv4* → 1x / 8 jam, lebih dari itu dihapus ⏰\n\n'

    text +=
      '📱 *ANTILINK WA — LINK GRUP WHATSAPP*\n' +
      '• *antilinkwa* → hapus link grup WA\n' +
      '• *antilinkwav2* → hapus pesan + kick user\n' +
      '• *antilinkwav3* → 3x limit harian, selebihnya dihapus\n' +
      '• *antilinkwav4* → 1x / 8 jam ⏰\n' +
      '• *antilinkwav5* → 1x / 24 jam 🕐\n\n'

    text +=
      '📢 *ANTILINK CH — LINK CHANNEL WHATSAPP*\n' +
      '• *antilinkch* → hapus link channel WA\n' +
      '• *antilinkchv2* → hapus pesan + kick user\n\n'

    text +=
      '☘️ *Cara Pakai*\n' +
      `➤ *${m.prefix}on antilink*\n` +
      `➤ *${m.prefix}off antilink*\n\n` +
      'Jangan salah aktifin ya... nanti grupmu sendiri yang ribet 😒💢'

    return m.reply(text)
  }
}

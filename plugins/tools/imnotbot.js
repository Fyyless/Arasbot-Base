// plugins/tools/imnotbot.js

import { activeCaptchas } from '../../lib/captcha.js'

export default {
  command: 'imnotbot',
  alias: ['iamnotbot', 'notbot', 'verif'],
  category: 'tools',
  description: 'Menjawab verifikasi Captcha AntiBot (Format: .imnotbot <code>).',

  async execute(m, { sock, args }) {
    if (!m.isGroup) {
      return m.reply('Hmph! Verifikasi antibot hanya berlaku di dalam grup, baka! 😤')
    }

    const captchaKey = `${m.chat}:${m.sender}`
    const pending = activeCaptchas.get(captchaKey)

    if (!pending) {
      return m.reply('Hmph! Kamu kan sedang tidak memiliki sesi Verifikasi AntiBot yang aktif di grup ini, baka! 😤✨')
    }

    // Jika pesan masuk ke plugin ini karena alasan apapun, validasi ditangani otomatis
    // oleh groupHandler sebelum plugin, atau bisa diproses di sini sebagai fallback.
    const code = args[0]
    if (!code) {
      return m.reply(
        `💡 *Format belum lengkap!*\nKetik: \`.imnotbot (kode)\`\nContoh: \`.imnotbot 8K9MP2AX\` dari Device \`${pending.deviceId}\`! 💢`
      )
    }
  }
}

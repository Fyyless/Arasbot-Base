// plugins/tools/isbot.js

import { analyzeMessageBot, formatIsBot2 } from '../../lib/isBot.js'
import {
  startCaptchaChallenge,
  generateCaptchaCode,
  generateCaptchaImage,
  extractDeviceId
} from '../../lib/captcha.js'

// quoted tidak punya .raw — bangun referensi quote dari key/message-nya.
function quoteRef(targetMsg, m) {
  if (targetMsg?.raw) return targetMsg.raw
  if (targetMsg?.key?.id) {
    return { key: targetMsg.key, message: targetMsg.rawMessage }
  }
  return m.raw || targetMsg
}

export default {
  command: 'isbot',
  alias: ['cekbot', 'botcheck'],
  category: 'tools',
  description: 'Mendeteksi apakah pengirim pesan menggunakan bot WhatsApp (Model 4-Pillar Verification Check).',
  onlyOwner: true,

  async execute(m, { client }) {
    const targetMsg = m.quoted ? m.quoted : m
    const result = analyzeMessageBot(targetMsg)

    if (!result) {
      return m.reply('Hmph! Gagal menganalisa pesan target tahu! 😤💢')
    }

    const formatted = formatIsBot2(result)
    const mentions = result.sender ? [result.sender] : []

    // 1. Kirim hasil diagnosa 4-Pillar teks terlebih dahulu
    await m.reply(formatted, { mentions })

    // 2. KHUSUS ISBOT: Meskipun "Sedang" (totalBobot > 0), target TETAP KENA tantangan!
    // Hanya yang benar-benar Rendah (0 Poin / Manusia Murni) yang lolos tanpa captcha.
    const shouldChallenge = result.isBot || result.keyakinan === '🟡 Sedang' || result.totalBobot > 0
    if (!shouldChallenge) {
      return
    }

    // 3. MULAI TANTANGAN CAPTCHA 45 DETIK + KICK
    const targetSender = result.sender
    const targetMention = targetSender ? `@${targetSender.split('@')[0].split(':')[0]}` : 'kamu'
    let targetDeviceId = extractDeviceId(targetMsg, 0)
    if (targetDeviceId === 0 && result.deviceId && typeof result.deviceId === 'string' && result.deviceId.startsWith(':')) {
      targetDeviceId = Number(result.deviceId.slice(1)) || 0
    }

    if (m.isGroup && targetSender) {
      // Cek apakah target adalah admin di grup atau owner
      const targetNum = String(targetSender).split('@')[0]
      const isTargetAdmin = m.participants?.some((p) => {
        const ids = [p.jid, p.lid, p.lidJid, p.phoneNumber, p.phoneJid].filter(Boolean)
        const same = ids.some(
          (id) => id === targetSender || String(id).split('@')[0] === targetNum
        )
        return same && !!(p.isAdmin || p.isSuperAdmin)
      })

      if (isTargetAdmin) {
        return m.reply(
          `_Hmph! Target ${targetMention} memiliki anomali/terdeteksi bot (${result.keyakinan}), tapi dia admin grup jadi nggak bisa aku pasangi timer kick! 😤_`,
          { mentions: [targetSender] }
        )
      }

      // Mulai Tantangan Captcha 45 Detik (Sama persis seperti AntiBot grup)
      return startCaptchaChallenge({
        client,
        chat: m.chat,
        sender: targetSender,
        mention: targetMention,
        indicators: result.indikator,
        quote: quoteRef(targetMsg, m),
        deviceId: targetDeviceId
      })
    } else {
      // Jika di private chat / DM: kirim kartu captcha visual tanpa kick
      const code = generateCaptchaCode(8)
      const captchaBuf = await generateCaptchaImage(code).catch(() => null)

      if (captchaBuf && client?.message?.send) {
        const captchaCaption =
          `🚨 *TANTANGAN VERIFIKASI ANTIBOT* 🤖💢\n\n` +
          `Hmph! ${targetMention} terdeteksi memiliki indikator mencurigakan (${result.keyakinan})!\n` +
          `Kalau kamu ngaku manusia asli, coba selesaikan *Verifikasi Antibot* pada gambar di atas!\n\n` +
          `💡 *Cara Jawab:* Ketik .imnotbot <code> (8 karakter pada gambar)\n` +
          `📱 *Device ID:* ${targetDeviceId}\n\n` +
          `_Buktikan kalau kamu bukan bot liar, baka! 😤💨_`

        return client.message.send(m.chat, {
          type: 'image',
          media: captchaBuf,
          caption: captchaCaption
        }, {
          quote: quoteRef(targetMsg, m),
          mentions
        })
      }
    }
  }
}

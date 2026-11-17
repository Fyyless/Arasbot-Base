// src/groupHandler.js

import chalk from 'chalk'
import {
  isGroupFeatureEnabled,
  addAntiLinkV3Limit,
  checkAntiLinkV4Limit,
  checkAntiLinkV5Limit,
  msToHMS
} from '../db/group.js'
import {
  isBadword,
  addBadwordWarning,
  resetBadwordWarning
} from '../db/badword.js'
import { getCachedGroupMetadata, getGroupMetadata } from '../db/groupCache.js'
import { analyzeMessageBot } from '../lib/isBot.js'
import {
  packHandler,
  startCaptchaChallenge,
  handleCaptchaVerification,
  isRecentlyVerified,
  extractDeviceId
} from '../lib/captcha.js'

// Filter Regex Antilink, AntilinkWa, AntilinkCh
export const UrlFull = /(https?:\/\/[^\s]+|www\.[^\s]+|(?:[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9]\.)+[a-zA-Z]{2,}(?:\/[^\s]*)?)/i
export const UrlWa = /(?:https?:\/\/)?chat\.whatsapp\.com\/[A-Za-z0-9]+(?:\?[^\s]*)?/i
export const UrlCh = /(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/[A-Za-z0-9]+(?:\?[^\s]*)?/i
export const WaMe = /(?:https?:\/\/)?wa\.me(?:\/[^\s]*)?/gi

// LRU Bounded Cache untuk Cooldown Peringatan (Mencegah Memory Leak)
class LRU extends Map {
  constructor(maxSize = 300) {
    super()
    this.maxSize = maxSize
  }
  get(key) {
    if (!super.has(key)) return undefined
    const val = super.get(key)
    super.delete(key)
    super.set(key, val)
    return val
  }
  set(key, val) {
    if (super.has(key)) super.delete(key)
    super.set(key, val)
    if (this.size > this.maxSize) {
      this.delete(this.keys().next().value)
    }
    return this
  }
}

const warningCooldown = new LRU(300)

async function sendWarning(client, replyJid, sender, text, cooldown = 30000) {
  const key = `${replyJid}:${sender}`
  const now = Date.now()
  const last = warningCooldown.get(key) || 0

  if (now - last < cooldown) {
    return false
  }

  warningCooldown.set(key, now)

  await client.message.send(replyJid, text, {
    mentions: [sender],
    quote: packHandler
  }).catch(() => {})

  return true
}

/**
 * Entry point utama pemeriksaan seluruh kebijakan pesan di grup
 * @returns {Promise<boolean>} true jika pesan telah ditangani/dihapus/diblokir
 */
export async function handleGroupMessage(m, client) {
  if (!m.isGroup) return false

  const replyJid = m.chat
  const sender = m.sender
  const mention = `@${sender.split('@')[0]}`


  // Cek metadata grup untuk validasi admin
  if (!getCachedGroupMetadata(replyJid)) {
    await getGroupMetadata(replyJid, client).catch(() => null)
  }

  const deleteMessage = async () => {
    if (!m.isBotAdmin) return false
    try {
      await client.message.send(replyJid, {
        type: 'revoke',
        target: m.raw || m.key || {
          remoteJid: replyJid,
          id: m.id,
          fromMe: false,
          participant: m.key?.participant || sender
        }
      })
      return true
    } catch (err) {
      console.error(chalk.red(`[GROUP] Gagal revoke pesan ${m.id}:`), err?.message || err)
      return false
    }
  }

  const kickUser = async () => {
    if (!m.isBotAdmin) return false
    try {
      await client.group.removeParticipants(replyJid, [sender])
      return true
    } catch (err) {
      console.error(chalk.red(`[GROUP] Gagal kick ${sender}:`), err?.message || err)
      return false
    }
  }

  const reactEmoji = async (emoji) => {
    try {
      await client.message.send(replyJid, {
        type: 'reaction',
        target: m.raw || m.key || {
          remoteJid: replyJid,
          id: m.id,
          fromMe: m.isFromMe,
          participant: m.key?.participant || sender
        },
        emoji
      })
      return true
    } catch (err) {
      console.error(chalk.red(`[GROUP] Gagal kirim reaksi ${emoji}:`), err?.message || err)
      return false
    }
  }

  // 1. Pemeriksaan Tantangan Captcha AntiBot yang Sedang Berjalan
  if (await handleCaptchaVerification(m, client, { deleteMessage, kickUser })) {
    return true
  }

  // 2. AntiBot Pro (Deteksi Multi-Layer Bot Asing dengan Verifikasi Captcha 45 Detik)
  if (isGroupFeatureEnabled(replyJid, 'antibot') && !m.isAdmin && !m.isOwner && !m.isFromMe) {
    if (!isRecentlyVerified(replyJid, sender)) {
      const botAnalysis = analyzeMessageBot(m)
      if (botAnalysis?.isBot) {
        await deleteMessage()

        let targetDeviceId = extractDeviceId(m, 0)
        if (targetDeviceId === 0 && botAnalysis?.deviceId && typeof botAnalysis.deviceId === 'string' && botAnalysis.deviceId.startsWith(':')) {
          targetDeviceId = Number(botAnalysis.deviceId.slice(1)) || 0
        }

        const challengeStarted = await startCaptchaChallenge({
          client,
          chat: replyJid,
          sender,
          mention,
          indicators: botAnalysis.indikator,
          quote: m.raw || packHandler,
          deviceId: targetDeviceId
        })

        if (!challengeStarted) {
          await sendWarning(
            client,
            replyJid,
            sender,
            `${mention}\nHmph! Bot asing mencurigakan terdeteksi! 😤🤖\n*Indikator:* ${botAnalysis.indikator}\nKamu langsung aku tendang sana, baka! 💢💨`
          )
          await kickUser()
        }

        return true
      }
    }
  }

  // Admin grup, Owner, atau bot sendiri bebas dari pembatasan pesan
  if (m.isAdmin || m.isOwner || m.isFromMe) {
    return false
  }


  // Deteksi Tag Status Grup & Status WhatsApp
  const rawMessage = m.raw?.message || {}
  const innerMessage =
    rawMessage.viewOnceMessage?.message ||
    rawMessage.ephemeralMessage?.message ||
    rawMessage.viewOnceMessageV2?.message?.viewOnceMessage?.message ||
    rawMessage
  const rootMessageKeys = Object.keys(innerMessage)

  const isTagSw =
    rootMessageKeys.includes('groupStatusMentionMessage') ||
    m.raw?.message?.protocolMessage?.type === 'STATUS_MENTION_MESSAGE'
  const isSwgc = rootMessageKeys.includes('groupStatusMessageV2')

  // 4. AntiSwGc & AntiSwGcV2
  if (isGroupFeatureEnabled(replyJid, 'antiswgc') && isSwgc) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nB-Baka! Ngapain spam share status di grup sih?! 😤📢\nPesannya udah aku hapus ya! Jangan bikin aku repot napa! 💢`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antiswgcv2') && isSwgc) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nUdah dibilang jangan share status di sini, masih aja ngeyel! 😤💢\nPesannya aku hapus dan kamu aku tendang keluar! Salah sendiri bikin aku kesel! 💥💨`
    )
    await kickUser()
    return true
  }

  // 5. AntiTagSw & AntiTagSwV2
  if (isGroupFeatureEnabled(replyJid, 'antitagsw') && isTagSw) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nHmph! Tag status WhatsApp terdeteksi! 😤📢\nPesannya langsung aku hapus ya! Jangan cari sensasi di grup ini! 💢`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antitagswv2') && isTagSw) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nBandel banget sih dibilangin! 😤💢\nTag status WhatsApp kamu aku hapus dan kamu aku usir dari grup! Rasain tuh! 💥💨`
    )
    await kickUser()
    return true
  }

  const text = m.text || m.caption || ''

  // 6. AntiHideTag & AntiHideTagV2
  const mentionedJids = m.mentionedJid || []
  const isHideTag = mentionedJids.length > 0 && !text.includes('@')

  if (isGroupFeatureEnabled(replyJid, 'antihidetag') && isHideTag) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nHeeh?! Berani-beraninya kamu hidetag diam-diam?! 😤📢\nPesan kamu langsung aku hapus ya! Jangan caper ngetag semua orang tanpa izin! 💢`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antihidetagv2') && isHideTag) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nDasar tukang bikin rusuh! Hidetag diam-diam terdeteksi! 😤💢\nPesan kamu aku hapus dan kamu langsung aku tendang keluar! Jangan balik lagi! 💥💨`
    )
    await kickUser()
    return true
  }

  if (!text) return false

  // 7. Badword, BadwordV2, BadwordV3
  const detectBadword = isBadword(replyJid, text)

  if (isGroupFeatureEnabled(replyJid, 'badwordv3') && detectBadword.status) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nKurang ajar banget ngomong kasar *${detectBadword.words.join(', ')}* di sini! 😤💢\nPesanmu aku hapus dan kamu langsung aku tendang keluar! Jangan salahin aku ya, kamu sendiri yang bandel! 💥💨`
    )
    await kickUser()
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'badwordv2') && detectBadword.status) {
    const count = addBadwordWarning(replyJid, sender)
    await deleteMessage()

    if (count < 3) {
      await sendWarning(
        client,
        replyJid,
        sender,
        `${mention}\nI-ih! Mulutnya kasar banget sih! 😤💢\nKata kotor *${detectBadword.words.join(', ')}* terdeteksi!\nPeringatan ke *${count}/3* ya! Kalau sampai 3 kali, beneran aku tendang keluar! 💢😣`
      )
      return true
    }

    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nUdah dibilangin berkali-kali masih aja ngomong kasar! 😤💢\nUdah 3x pelanggaran kan?! Keluar sana dari grup, baka! 💥💨`
    )
    await kickUser()
    resetBadwordWarning(replyJid, sender)
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'badword') && detectBadword.status) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nI-ih! Mulutnya kasar banget sih, baka! 😤💢\nKata kotor *${detectBadword.words.join(', ')}* terdeteksi! Pesannya aku hapus, jaga omonganmu dong! 😒`
    )
    return true
  }

  // ==========================================
  // 8. PEMERIKSAAN TAUTAN / ANTILINK
  // ==========================================
  const hasWaMe = WaMe.test(text)
  const textWithoutWaMe = text.replace(WaMe, ' ')
  const isUrlFull = UrlFull.test(textWithoutWaMe)
  const isWaMe = hasWaMe && !isUrlFull

  const isUrlWa = UrlWa.test(text)
  const isUrlCh = UrlCh.test(text)

  // A. ANTILINK (SEMUA LINK)
  if (isGroupFeatureEnabled(replyJid, 'antilink') && isUrlFull && !isWaMe) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nB-Baka! Ngapain sebar link sembarangan di sini?! 😤💢\nPesan kamu udah aku hapus ya! Jangan bikin aku pusing deh... paham kan?! 😒`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antilinkv2') && isUrlFull && !isWaMe) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nHmph! Berani-beraninya sebar link di sini! 😤💢\nPesan kamu aku hapus dan kamu langsung aku tendang keluar! Makanya patuhi aturan, baka! 💥💨`
    )
    await kickUser()
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antilinkv3') && isUrlFull && !isWaMe) {
    const count = addAntiLinkV3Limit(replyJid, sender, 'antilinkv3')

    if (count <= 3) {
      const emoji = ['1️⃣', '2️⃣', '3️⃣'][count - 1]
      await reactEmoji(emoji)
      return true
    }

    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nHmph! Kamu udah kirim link lebih dari 3 kali tahu! 😤💢\nPesannya aku hapus ya! Tunggu reset jam *00:00 WIB* baru boleh kirim lagi! Ganggu banget sih! 😒⏰`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antilinkv4') && isUrlFull && !isWaMe) {
    const limit = checkAntiLinkV4Limit(replyJid, sender, 'antilinkv4')

    if (limit.allowed) {
      await reactEmoji('✅')
      return true
    }

    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nB-Baka! Kamu kan baru aja kirim link tadi! 😤💢\nPesan kamu aku hapus ya! Batasnya itu cuma *1x per 8 jam* tahu!\nCoba lagi *${msToHMS(limit.remaining)}* lagi, jangan maksa napa! 😒⏰`
    )
    return true
  }

  // B. ANTILINK WA (GRUP WHATSAPP)
  if (isGroupFeatureEnabled(replyJid, 'antilinkwa') && isUrlWa) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nHmph! Link grup WhatsApp lain terdeteksi! 😤📱\nPesan kamu langsung aku hapus ya! Dilarang keras promosi grup lain di sini, baka! 💢`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antilinkwav2') && isUrlWa) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nMau ngajak perang ya, sebar link grup lain di sini?! 😤💢\nPesan kamu aku hapus dan kamu langsung aku tendang keluar grup! Hus hus, pergi sana! 💥💨`
    )
    await kickUser()
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antilinkwav3') && isUrlWa) {
    const count = addAntiLinkV3Limit(replyJid, sender, 'antilinkwav3')

    if (count <= 3) {
      const emoji = ['1️⃣', '2️⃣', '3️⃣'][count - 1]
      await reactEmoji(emoji)
      return true
    }

    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nHmph! Kebanyakan kirim link grup WhatsApp lain tahu! 😤📱\nUdah lebih dari 3 kali jadi langsung aku hapus ya! Tunggu reset jam *00:00 WIB* sana! 💢⏰`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antilinkwav4') && isUrlWa) {
    const limit = checkAntiLinkV4Limit(replyJid, sender, 'antilinkwav4')

    if (limit.allowed) {
      await reactEmoji('✅')
      return true
    }

    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nB-Baka! Kamu baru aja kirim link grup WhatsApp tadi! 😤💢\nPesan kamu aku hapus ya! Batasnya cuma *1x per 8 jam*!\nSabar dikit, tunggu *${msToHMS(limit.remaining)}* lagi! Jangan ngeyel! 😒⏰`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antilinkwav5') && isUrlWa) {
    const limit = checkAntiLinkV5Limit(replyJid, sender, 'antilinkwav5')

    if (limit.allowed) {
      await reactEmoji('✅')
      return true
    }

    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nDasar nggak sabaran! Kamu kan udah kirim link grup WhatsApp hari ini! 😤💢\nPesan kamu aku hapus ya! Batasnya cuma *1x per 24 jam* tahu!\nTunggu *${msToHMS(limit.remaining)}* lagi sana! 😒🕐`
    )
    return true
  }

  // C. ANTILINK CH (SALURAN WHATSAPP)
  if (isGroupFeatureEnabled(replyJid, 'antilinkch') && isUrlCh) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nHmph! Link channel / saluran WhatsApp terdeteksi! 😤📢\nPesan kamu aku hapus ya! Jangan sembarangan promosi saluran di sini! 💢`
    )
    return true
  }

  if (isGroupFeatureEnabled(replyJid, 'antilinkchv2') && isUrlCh) {
    await deleteMessage()
    await sendWarning(
      client,
      replyJid,
      sender,
      `${mention}\nUdah tahu dilarang masih aja nekat sebar link saluran! 😤💢\nPesannya aku hapus dan kamu langsung aku usir keluar grup! Rasain tuh! 💥💨`
    )
    await kickUser()
    return true
  }

  return false
}

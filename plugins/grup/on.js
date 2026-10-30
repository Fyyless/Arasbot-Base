// plugins/grup/on.js

import { AVAILABLE_FEATURES, getAllGroupFeatures, setGroupFeature } from '../../db/group.js'

export const EMOJION = '💢'
export const EMOJIOFF = '💤'

export function formatFeatureList(features, prefix = '.', isOff = false) {
  const sortedKeys = Object.keys(AVAILABLE_FEATURES).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  )

  let text =
    'Hmph... ini daftar fitur grupnya ya! Jangan asal pencet, baka! 😤✨\n\n' +
    `• ${EMOJION} : *on*\n` +
    `• ${EMOJIOFF} : *off*\n\n`

  for (const key of sortedKeys) {
    const isEnabled = Boolean(features[key]?.enabled)
    text += `${isEnabled ? EMOJION : EMOJIOFF} *${key}*\n`
  }

  if (isOff) {
    text += `\n_Kalau mau kamu matiin, pakai: \`${prefix}off <namafitur>\` ya! 💢_`
  } else {
    text += `\n_Kalau mau kamu aktifin, pakai: \`${prefix}on <namafitur>\` ya! 💢_`
  }
  return text
}

export default {
  command: 'on',
  alias: ['enable', 'aktifkan'],
  category: 'grup',
  description: `> Mengaktifkan fitur grup.

contoh penggunaan:
> \`.on antilink\`
> \`.on\` (melihat daftar fitur)`,
  help: '<nama_fitur>',
  onlyGroup: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { args }) {
    const featureKey = args[0]?.trim().toLowerCase()

    if (!featureKey) {
      const features = getAllGroupFeatures(m.chat)
      return m.reply(formatFeatureList(features, m.prefix, false))
    }

    const feature = AVAILABLE_FEATURES[featureKey]
    if (!feature) {
      return m.reply(
        'E-eh? Fitur itu nggak ketemu tahu! 😵‍💫\n\n' +
        `Coba cek daftar fitur dengan *${m.prefix}on* dulu ya. Jangan asal ketik, baka! 💢`
      )
    }

    const features = getAllGroupFeatures(m.chat)
    if (features[featureKey]?.enabled) {
      return m.reply(
        `Hmph... fitur *${featureKey}* sudah aktif dari tadi kok 😤${EMOJION}\n\n` +
        'Masa mau dinyalain dua kali sih, baka... 💢'
      )
    }

    setGroupFeature(m.chat, featureKey, true)

    // Saling menonaktifkan mode Welcome (welcome, welcomeimg, welcomevid)
    if (featureKey === 'welcome') {
      setGroupFeature(m.chat, 'welcomeimg', false)
      setGroupFeature(m.chat, 'welcomevid', false)
    } else if (featureKey === 'welcomeimg') {
      setGroupFeature(m.chat, 'welcome', false)
      setGroupFeature(m.chat, 'welcomevid', false)
    } else if (featureKey === 'welcomevid') {
      setGroupFeature(m.chat, 'welcome', false)
      setGroupFeature(m.chat, 'welcomeimg', false)
    }
    // Saling menonaktifkan mode Left (left, leftimg, leftvid)
    else if (featureKey === 'left') {
      setGroupFeature(m.chat, 'leftimg', false)
      setGroupFeature(m.chat, 'leftvid', false)
    } else if (featureKey === 'leftimg') {
      setGroupFeature(m.chat, 'left', false)
      setGroupFeature(m.chat, 'leftvid', false)
    } else if (featureKey === 'leftvid') {
      setGroupFeature(m.chat, 'left', false)
      setGroupFeature(m.chat, 'leftimg', false)
    }

    let extraWarning = ''
    if (featureKey.startsWith('antilink') && !m.isBotAdmin) {
      extraWarning = '\n\n⚠️ *A-Awas ya:* Aku kan belum jadi Admin di grup ini! Mana bisa aku beraksi kalau belum kamu jadiin Admin dulu, baka! 😤💢'
    }

    return m.reply(
      `${EMOJION} Fitur *${featureKey}* berhasil aku nyalain 😤✨\n\n` +
      `Hmph... aku cuma nurutin perintah admin kok, bukan karena peduli ya! 💢😳${extraWarning}`
    )
  }
}

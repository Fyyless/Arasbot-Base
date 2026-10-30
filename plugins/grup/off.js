// plugins/grup/off.js

import { AVAILABLE_FEATURES, getAllGroupFeatures, setGroupFeature } from '../../db/group.js'
import { EMOJION, EMOJIOFF, formatFeatureList } from './on.js'

export default {
  command: 'off',
  alias: ['disable', 'matikan'],
  category: 'grup',
  description: `> Menonaktifkan fitur grup.

contoh penggunaan:
> \`.off antilink\`
> \`.off\` (melihat daftar fitur)`,
  help: '<nama_fitur>',
  onlyGroup: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { args }) {
    const featureKey = args[0]?.trim().toLowerCase()

    if (!featureKey) {
      const features = getAllGroupFeatures(m.chat)
      return m.reply(formatFeatureList(features, m.prefix, true))
    }

    const feature = AVAILABLE_FEATURES[featureKey]
    if (!feature) {
      return m.reply(
        'E-eh? Fitur itu nggak ketemu tahu! 😵‍💫\n\n' +
        `Coba cek daftar fitur dengan *${m.prefix}off* dulu ya. Jangan asal ketik, baka! 💢`
      )
    }

    const features = getAllGroupFeatures(m.chat)
    if (!features[featureKey]?.enabled) {
      return m.reply(
        `Hmph... fitur *${featureKey}* emang sudah mati dari tadi kok 😤${EMOJIOFF}\n\n` +
        'Masa mau dimatiin dua kali sih, baka... 💢'
      )
    }

    setGroupFeature(m.chat, featureKey, false)

    return m.reply(
      `${EMOJIOFF} Fitur *${featureKey}* udah berhasil aku matiin! 😤💤\n\n` +
      'Hmph... aku cuma nurutin perintah admin kok, bukan karena peduli ya! 💢😳'
    )
  }
}

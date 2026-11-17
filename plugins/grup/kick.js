// plugins/grup/kick.js

import { executeParticipantAction, extractTarget, formatTargetUsage } from '../../lib/utils.js'

export default {
  command: 'kick',
  alias: ['kickmember', 'tendang', 'dor'],
  category: 'grup',
  description: `> Mengeluarkan anggota dari grup.

*Keterangan Format:*
• \`<@mention>\` = mention target.
• \`<nomor HP>\` = nomor HP target (contoh: 628xxxx).
• (reply) = reply pesan target.

contoh penggunaan:
> \`.kick @mention\`
> \`.kick\` (reply pesan target)`,
  help: '(@mention/nomor/reply)',
  onlyGroup: true,
  onlyBotAdmin: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { client, args }) {
    const targets = extractTarget(m, args, { multiple: true })
    if (!targets.length) return m.reply(formatTargetUsage(m))

    const creds = client.getCredentials?.()
    const botPn = creds?.meJid?.split(':')[0]?.split('@')[0]
    const botLid = creds?.meLid?.split(':')[0]?.split('@')[0]

    const filtered = targets.filter((t) => {
      const num = String(t).split(':')[0]?.split('@')[0]
      return num !== botPn && num !== botLid
    })

    if (filtered.length !== targets.length) {
      await m.reply('Heeh?! Mau ngeluarin aku?! Kurang ajar banget sih, b-baka! 💢😤')
    }
    if (!filtered.length) return

    return executeParticipantAction(m, { client }, {
      method: 'removeParticipants',
      action: 'remove',
      successTitle: 'Hmph! Orang-orang ini udah aku tendang keluar dari grup! 😤💨',
      failureTitle: 'Cih... gagal ngusir mereka nih: 💢',
      targets: filtered
    })
  }
}


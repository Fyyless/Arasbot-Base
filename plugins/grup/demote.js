// plugins/grup/demote.js

import { executeParticipantAction, extractTarget, formatTargetUsage } from '../../lib/utils.js'

export default {
  command: 'demote',
  alias: ['unadmin', 'hapusadmin', 'dm'],
  category: 'grup',
  description: `> Menurunkan hak admin anggota grup menjadi member biasa.

*Keterangan Format:*
• \`<@mention>\` = mention target.
• \`<nomor HP>\` = nomor HP target (contoh: 628xxxx).
• (reply) = reply pesan target.

contoh penggunaan:
> \`.demote @mention\`
> \`.demote\` (reply pesan target)`,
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
      await m.reply('Heeh?! Mau nurunin jabatan adminku?! Enak aja, b-baka! 💢😤')
    }
    if (!filtered.length) return

    return executeParticipantAction(m, { client }, {
      method: 'demoteParticipants',
      action: 'demote',
      successTitle: 'Hmph, jabatan admin dia udah aku cabut tuh! Jadi member biasa sana! 😤🔻',
      failureTitle: 'Cih... gagal nurunin jabatan mereka: 💢',
      targets: filtered
    })
  }
}


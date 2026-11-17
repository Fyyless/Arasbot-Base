// plugins/grup/promote.js

import { executeParticipantAction } from '../../lib/utils.js'

export default {
  command: 'promote',
  alias: ['jadikanadmin', 'jadiadmin', 'pm'],
  category: 'grup',
  description: `> Menaikkan anggota menjadi admin grup.

*Keterangan Format:*
• \`<@mention>\` = mention target.
• \`<nomor HP>\` = nomor HP target (contoh: 628xxxx).
• (reply) = reply pesan target.

contoh penggunaan:
> \`.promote @mention\`
> \`.promote\` (reply pesan target)`,
  help: '(@mention/nomor/reply)',
  onlyGroup: true,
  onlyBotAdmin: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { client, args }) {
    return executeParticipantAction(m, { client, args }, {
      method: 'promoteParticipants',
      action: 'promote',
      successTitle: 'Hmph, selamat ya udah aku angkat jadi admin! Jangan malas-malasan! 😤👑',
      failureTitle: 'Cih... gagal naikin jabatan mereka nih: 💢',
      args
    })
  }
}


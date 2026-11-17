// plugins/grup/add.js

import { executeParticipantAction } from '../../lib/utils.js'

export default {
  command: 'add',
  alias: ['addmember', 'invitemember', 'tambah'],
  category: 'grup',
  description: `> Menambahkan anggota baru ke grup.

*Keterangan Format:*
• \`<nomor HP>\` = nomor HP target (contoh: 628xxxx).
• \`<@mention>\` = mention target.
• (reply) = reply pesan target.

contoh penggunaan:
> \`.add 628xxxx\`
> \`.add\` (reply pesan target)
> \`.add @mention\``,
  help: '<nomor/@mention/reply>',
  onlyGroup: true,
  onlyBotAdmin: true,
  onlyAdmin: true,
  typing: true,

  async execute(m, { client, args }) {
    return executeParticipantAction(m, { client, args }, {
      method: 'addParticipants',
      action: 'add',
      successTitle: 'Hmph, orangnya udah berhasil aku masukin ya! Jangan GR dulu! 😤✨',
      failureTitle: 'Ugh... gagal masukin mereka nih: 💢',
      args
    })
  }
}


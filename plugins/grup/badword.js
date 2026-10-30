// plugins/grup/badword.js

import { getGroupBadwords } from '../../db/badword.js'
import { isGroupFeatureEnabled } from '../../db/group.js'

export default {
  command: 'badword',
  alias: ['listbadword', 'cekbadword'],
  category: 'grup',
  description: `> Melihat daftar kata terlarang (badword) yang aktif di grup ini.

contoh penggunaan:
> \`.badword\``,
  help: '',
  onlyGroup: true,
  typing: true,

  async execute(m) {
    const words = getGroupBadwords(m.chat)

    // Cek status fitur badword di grup
    const isBadword1 = isGroupFeatureEnabled(m.chat, 'badword')
    const isBadword2 = isGroupFeatureEnabled(m.chat, 'badwordv2')
    const isBadword3 = isGroupFeatureEnabled(m.chat, 'badwordv3')

    let statusMode = 'Mati (off)'
    if (isBadword3) statusMode = 'Aktif (Badword V3 - Hapus & Kick)'
    else if (isBadword2) statusMode = 'Aktif (Badword V2 - Warning 3x)'
    else if (isBadword1) statusMode = 'Aktif (Badword V1 - Hapus Pesan)'

    if (!words.length) {
      return m.reply(
        'Hmph... belum ada kata terlarang yang didaftarkan di grup ini 😴\n\n' +
        `• Status Fitur: *${statusMode}*\n` +
        `• Total Kata: *0*\n\n` +
        `Admin bisa menambahkan kata terlarang pakai:\n` +
        `> *${m.prefix}addbadword <kata>*\n\n` +
        `Dan aktifkan fiturnya pakai:\n` +
        `> *${m.prefix}on badword* / *${m.prefix}on badwordv2* / *${m.prefix}on badwordv3* 💢`
      )
    }

    let text =
      `Hmph... ini daftar kata terlarang di grup ini ya 😤📋\n\n` +
      `• Status Fitur: *${statusMode}*\n` +
      `• Total: *${words.length}* kata terdaftar\n\n` +
      `*Daftar Kata:*\n`

    text += words.map((w, i) => `${i + 1}. *${w}*`).join('\n')

    text +=
      `\n\n*Kelola Kata Terlarang:*\n` +
      `• Tambah kata: *${m.prefix}addbadword <kata>*\n` +
      `• Hapus kata: *${m.prefix}delbadword <kata>*`

    return m.reply(text)
  }
}


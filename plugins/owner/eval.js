// plugins/owner/eval.js

import { runUserCode } from '../../lib/function.js'

export default {
  command: '>',
  alias: ['eval', 'ev', '=>', '!!'],
  category: 'owner',
  description: `> Menjalankan kode JavaScript secara langsung dari chat.

*Keterangan Format:*
> \`<code>\` = kode JavaScript yang ingin dijalankan.

contoh penggunaan:
> \`.eval 1 + 1\` atau \`> 1 + 1\``,
  help: '<code>',
  onlyOwner: true,

  async execute(m, { client }) {
    let code = m.text.slice(m.prefix.length + m.command.length).trim()
    if (!code && m.quoted?.text) {
      code = m.quoted.text
    }
    if (!code) return m.reply('*Masukkan kode setelah prefix eval atau reply kode!*')

    try {
      const output = await runUserCode(code, m, client)
      return m.reply(output)
    } catch (err) {
      return m.reply(`❌ Kode gagal dijalankan: ${err?.message || err}`)
    }
  }
}


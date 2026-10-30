// plugins/owner/reload.js

import path from 'path'
import { fileURLToPath } from 'url'
import { reloadGlobalPlugins } from '../../lib/loadPlugins.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PLUGINS_DIR = path.resolve(__dirname, '..')

export default {
  command: 'reload',
  alias: ['rld', 'reloadplugins'],
  category: 'owner',
  description: 'Memuat ulang seluruh plugin dari disk ke memori.',
  onlyOwner: true,

  async execute(m) {
    const start = Date.now()

    try {
      const res = await reloadGlobalPlugins(PLUGINS_DIR)
      const duration = Date.now() - start

      await m.reply(`⚡ *RELOAD BERHASIL!*\n\n◦ Total Plugin: *${res.loaded} plugin*\n◦ Waktu Proses: *${duration}ms*`)
    } catch (err) {
      await m.reply(`❌ *Gagal reload:* ${err?.message || err}`)
    }
  }
}


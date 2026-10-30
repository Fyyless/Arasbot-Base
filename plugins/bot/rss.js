// plugins/bot/rss.js

import os from 'os'
import { formatBytes } from '../../lib/utils.js'
import { runMemoryCleanup } from '../../lib/memoryManager.js'

export default {
  command: 'rss',
  alias: ['memory', 'mem', 'ram'],
  category: 'bot',
  description: 'Menampilkan detail penggunaan memori (RAM/RSS) dan opsi pembersihan (gc/clean).',
  typing: true,

  async execute(m) {
    const rawArg = String(m.args?.[0] || '').toLowerCase().trim()

    // Opsi Pembersihan Manual (.rss clean / .rss gc)
    if (['clean', 'gc', 'flush', 'compact'].includes(rawArg)) {
      await m.reply('I-ih sabar! Aku lagi bersih-bersih sampah memori nih, jangan berisik ya! 😤🧹')
      const { before, after, freed } = await runMemoryCleanup()

      const text =
        `*Memory Purge Success*\n\n` +
        `📦 *Hasil Pemangkasan Memori:*\n` +
        `  ◦ *RSS Sebelumnya:* ${formatBytes(before.rss)}\n` +
        `  ◦ *RSS Sekarang:* ${formatBytes(after.rss)}\n` +
        `  ◦ *RSS Dihemat:* \`${freed.rss > 0 ? formatBytes(freed.rss) : '0 B'}\`\n\n` +
        `  ◦ *Heap Used:* ${formatBytes(after.heapUsed)} / ${formatBytes(after.heapTotal)}\n` +
        `  ◦ *Heap Dihemat:* \`${freed.heap > 0 ? formatBytes(freed.heap) : '0 B'}\`\n\n` +
        `💾 *Status Storage:*\n` +
        `  ◦ Seluruh SQLite WAL database di-checkpoint ke \`0 bytes\`.\n` +
        `  ◦ Cache libvips/sharp dinonaktifkan.\n` +
        `  ◦ V8 GC Triggered: \`${typeof global.gc === 'function' ? 'Aktif' : 'Pasif (Run node --expose-gc)'}\`\n\n` +
        `_Hmph! Memori udah bersih dan lega lagi kan?! Jangan boros-boros bikin memoriku bengkak, baka! 😤✨_`

      return m.reply(text)
    }

    const mem = process.memoryUsage()
    const totalMem = os.totalmem()
    const freeMem = os.freemem()
    const usedMem = totalMem - freeMem

    const text =
      `*Memory Usage*\n\n` +
      `📦 *Node.js Process:*\n` +
      `  ◦ *RSS (Real RAM):* ${formatBytes(mem.rss)}\n` +
      `  ◦ *Heap Used:* ${formatBytes(mem.heapUsed)} / ${formatBytes(mem.heapTotal)}\n` +
      `  ◦ *External:* ${formatBytes(mem.external)}\n` +
      `  ◦ *Array Buffers:* ${formatBytes(mem.arrayBuffers)}\n\n` +
      `🖥️ *Server System:*\n` +
      `  ◦ *Total RAM:* ${formatBytes(totalMem)}\n` +
      `  ◦ *Used RAM:* ${formatBytes(usedMem)} (${((usedMem / totalMem) * 100).toFixed(1)}%)\n` +
      `  ◦ *Free RAM:* ${formatBytes(freeMem)}\n\n` +
      `💡 _Kalau ngerasa memori kepenuhan, ketik \`.rss clean\` biar aku bersihin, baka! 😤🧹_`

    await m.reply(text)
  }
}

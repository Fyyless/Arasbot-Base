// lib/errorReporter.js

import chalk from 'chalk'
import path from 'path'
import { config } from '../settings.js'

function extractErrorLocation(error) {
  const stack = error?.stack
  if (typeof stack !== 'string') return null

  const match = stack.split('\n').slice(1)
    .map((line) => line.match(/\(?((?:file:\/\/)?\/[^\s():]+):(\d+):(\d+)\)?/))
    .find((m) => m && !m[1].includes('node_modules'))

  if (!match) return null
  const [, rawPath, lineNo, colNo] = match
  const cleanPath = rawPath.replace('file://', '').split('?')[0]
  return `${path.relative(process.cwd(), cleanPath) || cleanPath}:${lineNo}:${colNo}`
}

export async function reportError(client, m, error, commandName = 'unknown') {
  const senderJid = m?.sender || 'unknown'
  const errorLocation = extractErrorLocation(error)
  const errorDetail = error?.stack || error?.message || String(error || 'Internal Error')

  console.error(chalk.bgRed.white(' ERROR '), chalk.red(`command=.${commandName} chat=${m?.chat || '-'} sender=${senderJid}`))
  if (errorLocation) console.error(chalk.yellow('Lokasi   :'), errorLocation)
  console.error(errorDetail)

  // Balas ke user yang mengeksekusi
  await m.reply(`${config.pesan.error || 'Terjadi kesalahan.'}\n\n❌ *Error:* \`${error?.message || 'Internal Error'}\``).catch(() => {})

  // Lapor ke nomor owner jika diaktifkan
  if (!config.reportErrorToOwner || !config.owner) return

  const ownerJid = `${String(config.owner).replace(/\D/g, '')}@s.whatsapp.net`
  const reportMessage =
    `⚠️ *LAPORAN ERROR FITUR BOT* ⚠️\n\n` +
    `👤 *Pengirim:* ${m?.pushName || 'User'} (@${senderJid.split('@')[0]})\n` +
    `📍 *Chat:* ${m?.isGroup ? `Grup: ${m.groupName || m.chat}` : 'Private Chat'}\n` +
    `🛠️ *Perintah:* .${commandName}\n` +
    `💬 *Isi Pesan:* "${m?.text || '[Media/Kosong]'}"\n` +
    `${errorLocation ? `📁 *Lokasi File:* \`${errorLocation}\`\n` : ''}` +
    `\n❌ *Error Detail:*\n\`\`\`${errorDetail.slice(0, 1500)}\`\`\``

  await client.message.send(ownerJid, { conversation: reportMessage }, {
    mentions: [senderJid],
    plain: true
  }).then(() => {
    console.log(chalk.green('[REPORT] Notifikasi error berhasil dikirim ke Owner.'))
  }).catch((err) => {
    console.error(chalk.red('[REPORT] Gagal kirim notifikasi error ke owner:'), err?.message || err)
  })
}


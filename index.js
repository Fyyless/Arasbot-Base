// index.js

// Terapkan patch kompatibilitas zapo-js lebih dulu (idempoten, ditandai dengan marker).
import './patch.js'

import chalk from 'chalk'
import { createClient } from './src/createClient.js'
import { connectionHandler } from './src/connectionHandler.js'
import { messageHandler } from './src/messageHandler.js'
import { groupEventHandler } from './src/groupEventHandler.js'
import { initMemoryManager } from './lib/memoryManager.js'
import { startPrayerScheduler } from './lib/scheduled.js'

let client

try {
  initMemoryManager()
  client = createClient()

  connectionHandler(client)
  groupEventHandler(client)
  startPrayerScheduler(client)

  messageHandler(client).catch((err) => {
    console.error(
      chalk.red('[MESSAGE] Handler error:'),
      err?.stack || err?.message || err
    )
  })

  await client.connect()
} catch (err) {
  console.error(
    chalk.red('[WA] Gagal connect awal:'),
    err?.stack || err?.message || err
  )
  process.exit(1)
}

let shuttingDown = false

async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true

  console.log(chalk.yellow(`\n[WA] Menerima ${signal}, menutup koneksi...`))

  try {
    if (client) {
      await client.disconnect()
    }
  } catch (err) {
    console.error(
      chalk.red('[WA] Gagal menutup koneksi:'),
      err?.stack || err?.message || err
    )
  }

  process.exit(0)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))


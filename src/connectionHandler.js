// src/connectionHandler.js

import qrcode from 'qrcode-terminal'
import chalk from 'chalk'
import readline from 'node:readline'
import { config } from '../settings.js'
import { markBotOnline, markBotOffline, markOfflineResume } from './messageHandler.js'

const MAX_RECONNECT_ATTEMPTS = 10

async function requestPairing(client) {
  try {
    let phoneNumber = config.botNumber ? String(config.botNumber).replace(/\D/g, '') : ''

    if (!phoneNumber) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
      phoneNumber = (await new Promise((res) =>
        rl.question(chalk.cyan('Masukkan nomor WA untuk Pairing (Kosongkan jika ingin QR): '), res)
      )).replace(/\D/g, '')
      rl.close()
    }

    if (!phoneNumber) return

    let customCode = config.customPairing ? String(config.customPairing).trim().toUpperCase() : null

    if (customCode && (customCode.length !== 8 || !/^[1-9A-HJ-NP-TV-Z]{8}$/.test(customCode))) {
      console.log(chalk.red.bold(`[ERROR] Custom Code "${customCode}" tidak valid! (Harus 8 Karakter & tanpa 0, I, O, U)`))
      return
    }

    const code = customCode
      ? await client.auth.requestPairingCode(phoneNumber, true, customCode)
      : await client.auth.requestPairingCode(phoneNumber)

    const formatted = code?.match(/.{1,4}/g)?.join('-') ?? code

    console.log(chalk.bgMagenta.white.bold('\n   KODE PAIRING ANDA:   '))
    console.log(chalk.bgBlack.greenBright.bold(`      ${formatted}      `))
    console.log(chalk.yellow('\nTautkan HP dengan kode pairing di atas.\n'))
  } catch (err) {
    console.log(chalk.red('[Pairing] Gagal:'), err?.message || err)
  }
}

function createReconnector(client) {
  let attempt = 0
  let isReconnecting = false

  async function reconnect(reason = '') {
    if (isReconnecting) return
    isReconnecting = true

    try {
      while (attempt < MAX_RECONNECT_ATTEMPTS) {
        let delayMs = Math.min(30_000, 2_000 * 2 ** attempt)
        attempt += 1

        console.log(chalk.yellow(`[WA] Reconnect dalam ${delayMs / 1000}s (percobaan ke-${attempt})`))
        await new Promise((res) => setTimeout(res, delayMs))

        try {
          await client.connect()
          return
        } catch (err) {
          console.error(chalk.red('[WA] Reconnect gagal:'), err?.message || err)
        }
      }
      console.log(chalk.bgRed.white.bold(`\n [WA] Gagal reconnect setelah ${attempt}x percobaan. \n`))
    } finally {
      isReconnecting = false
    }
  }

  return {
    reconnect,
    resetAttempts: () => { attempt = 0 }
  }
}

export function connectionHandler(client) {
  const { reconnect, resetAttempts } = createReconnector(client)
  let isPairingRequested = false

  // WA flush antrean offline setelah reconnect. Dipakai buat menahan semua
  // pesan selama catch-up, karena `event.offline` sering nggak diset.
  client.on('offline_resume', (event) => markOfflineResume(event))

  client.on('connection', (event) => {
    if (event.status === 'open') {
      resetAttempts()
      markBotOnline(client)
      isPairingRequested = false
      console.log(chalk.bgGreen.black.bold('\n 🚀 [WA] BOT BERHASIL TERHUBUNG! \n'))
      return
    }

    markBotOffline()

    if (event.isLogout) {
      console.log(chalk.bgRed.white.bold('\n ⚠️ [WA] Sesi bot telah di-logout dari HP. \n'))
      return
    }

    console.log(chalk.yellow(`[WA] Koneksi terputus: ${event.reason ?? 'unknown'}`))
    void reconnect(event.reason ?? '')
  })

  client.on('auth_qr', ({ qr, ttlMs }) => {
    if (!config.usePairingCode) {
      console.log(chalk.cyan.bold('\n── QR CODE ──'))
      qrcode.generate(qr, { small: true })
      console.log(chalk.gray(`QR berlaku ${ttlMs}ms`))
    }

    if (config.usePairingCode && !isPairingRequested) {
      isPairingRequested = true
      void requestPairing(client)
    }
  })

  client.on('auth_pairing_required', ({ forceManual } = {}) => {
    // Setelah reconnect/QR habis, zapo bisa minta pairing manual lagi.
    // Jangan diblokir oleh latch lama.
    if (forceManual) isPairingRequested = false
    if (config.usePairingCode && !isPairingRequested) {
      isPairingRequested = true
      void requestPairing(client)
    }
  })

  client.on('auth_paired', ({ credentials }) => {
    console.log(chalk.green.bold(`\n[WA] Berhasil login sebagai ${credentials.meJid}\n`))
  })
}


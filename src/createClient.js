// src/createClient.js

import fs from 'fs'
import { createStore, WaClient } from 'zapo-js'
import { createSqliteStore } from '@zapo-js/store-sqlite'
import { createMediaProcessor } from '@zapo-js/media-utils'
import { voipPlugin } from '@zapo-js/voip'
import { config } from '../settings.js'
import { installSelectiveGroupRelay } from '../lib/sendPrivateRelay.js'
import { installMessageInterceptor } from '../lib/messageInterceptor.js'
import crmstore from '../lib/crmstore.js'
import { installViewOnceListener } from '../plugins/tools/rvo.js'
import { installStcListener } from '../plugins/maker/stc.js'
import { installVoipListeners, MAX_CONCURRENT_CALLS } from '../lib/voip.js'
import { SESSION_DIR, SESSION_DB_PATH } from '../lib/paths.js'

global.crmstore = crmstore

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err?.stack || err?.message || err)
})

process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED REJECTION]', reason)
})

const SESSION_ID = 'default'

export function createClient() {
  if (!fs.existsSync(SESSION_DIR)) {
    fs.mkdirSync(SESSION_DIR, { recursive: true })
    console.log(`[SESSION] Folder "${SESSION_DIR}" dibuat otomatis.`)
  }

  const store = createStore({
    backends: {
      sqlite: createSqliteStore({ path: SESSION_DB_PATH })
    },
    providers: {
      auth: 'sqlite',
      signal: 'sqlite',
      preKey: 'sqlite',
      session: 'sqlite',
      identity: 'sqlite',
      senderKey: 'sqlite',
      appState: 'sqlite',
      privacyToken: 'sqlite',
      messages: 'none',
      threads: 'none',
      contacts: 'none'
    }
  })

  const noopLogger = {
    level: 'error',
    trace() {},
    debug() {},
    info() {},
    warn() {},
    error() {},
    child() { return noopLogger }
  }

  const voipEnabled = Boolean(config.voip?.enabled)
  const plugins = voipEnabled
    ? [
        voipPlugin({
          maxConcurrentCalls: MAX_CONCURRENT_CALLS,
          participantAudio: false,
          logLevel: 'warn'
        })
      ]
    : []

  const client = new WaClient(
    {
      store,
      sessionId: SESSION_ID,
      recoverFromClientTooOld: true,
      plugins,
      media: {
        processor: createMediaProcessor(),
        generateThumbnail: true,
        generateWaveform: true,
        normalizeVoiceNote: true
      }
    },
    noopLogger
  )

  installSelectiveGroupRelay(client)
  installMessageInterceptor(client)
  crmstore.bind(client)
  installViewOnceListener(client)
  installStcListener(client)
  installVoipListeners(client)

  return client
}


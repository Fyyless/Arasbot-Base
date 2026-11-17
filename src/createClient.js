// src/createClient.js

import fs from 'fs'
import path from 'path'
import { createStore, WaClient } from 'zapo-js'
import { createSqliteStore } from '@zapo-js/store-sqlite'
import { createMediaProcessor } from '@zapo-js/media-utils'
import { installSelectiveGroupRelay } from '../lib/sendPrivateRelay.js'
import { installMessageInterceptor } from '../lib/messageInterceptor.js'
import crmstore from '../lib/crmstore.js'

global.crmstore = crmstore

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err?.stack || err?.message || err)
})

process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED REJECTION]', reason)
})

const SESSION_DB_PATH = 'session/session.sqlite'
const SESSION_ID = 'default'

export function createClient() {
  const sessionDir = path.dirname(SESSION_DB_PATH)
  if (!fs.existsSync(sessionDir)) {
    fs.mkdirSync(sessionDir, { recursive: true })
    console.log(`[SESSION] Folder "${sessionDir}" dibuat otomatis.`)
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

  const client = new WaClient(
    {
      store,
      sessionId: SESSION_ID,
      recoverFromClientTooOld: true,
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

  return client
}


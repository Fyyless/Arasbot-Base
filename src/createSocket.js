// src/createSocket.js

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { createStore, WaClient } from 'zapo-js'
import { createSqliteStore } from '@zapo-js/store-sqlite'
import { createMediaProcessor } from '@zapo-js/media-utils'
import { attachWrappers } from '../lib/wrapper.js'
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

export function createSocket() {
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

  const sock = new WaClient(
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

  if (!sock.generateMessageTag) {
    sock.generateMessageTag = (prefix = '3EB0') => {
      return (prefix ? prefix : '') + crypto.randomBytes(8).toString('hex').toUpperCase()
    }
  }

  if (!sock.relayMessage) {
    sock.relayMessage = async (jid, message, options = {}) => {
      const { messageId, id, additionalNodes, customNodes, ...rest } = options
      const finalId = messageId || id || sock.generateMessageTag()
      const finalNodes = customNodes || additionalNodes || []
      const res = await sock.message.send(jid, message, {
        id: finalId,
        customNodes: finalNodes,
        ...rest
      })
      return res?.id || finalId
    }
  }

  if (!sock.sendMessage) {
    sock.sendMessage = async (jid, content, options = {}) => {
      const quote = options.quoted?.raw || options.quoted || options.quote
      if (content && typeof content === 'object') {
        if (content.document) {
          return await sock.message.send(
            jid,
            {
              type: 'document',
              media: content.document,
              fileName: content.fileName || 'file',
              mimetype: content.mimetype || 'application/octet-stream',
              caption: content.caption
            },
            { quote, ...options }
          )
        }
        if (content.image) {
          return await sock.message.send(
            jid,
            {
              type: 'image',
              media: content.image,
              caption: content.caption
            },
            { quote, ...options }
          )
        }
        if (content.video) {
          return await sock.message.send(
            jid,
            {
              type: 'video',
              media: content.video,
              caption: content.caption
            },
            { quote, ...options }
          )
        }
        if (content.text) {
          return await sock.message.send(
            jid,
            {
              type: 'text',
              text: content.text
            },
            { quote, ...options }
          )
        }
      }
      return await sock.message.send(jid, content, options)
    }
  }

  attachWrappers(sock)
  installSelectiveGroupRelay(sock)
  installMessageInterceptor(sock)
  crmstore.bind(sock)

  return sock
}


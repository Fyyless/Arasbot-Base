// src/groupEventHandler.js

import chalk from 'chalk'
import {
  hasGroupMetadata,
  patchGroupMetadata,
  invalidateGroupMetadata,
  getGroupMetadata
} from '../db/groupCache.js'
import { handleGroupParticipant } from './groupParticipant.js'

const PARTICIPANT_ACTIONS = new Set(['add', 'remove', 'promote', 'demote'])
// Nilai harus sesuai WaGroupEventAction di zapo-js 1.12.
// 'group_code'/'group_description' bukan action valid sejak 1.11.
const GROUP_METADATA_EVENTS_NEEDING_REFRESH = new Set([
  'subject',
  'description',
  'invite',
  'revoke_invite'
])

function patchParticipants(jid, action, participants) {
  return patchGroupMetadata(jid, (metadata) => {
    if (!Array.isArray(metadata.participants)) return

    const targetJids = action !== 'add' ? new Set(participants.map((p) => p.jid)) : null

    switch (action) {
      case 'add':
        for (const p of participants) {
          if (!metadata.participants.some((mp) => mp.jid === p.jid)) {
            metadata.participants.push({
              jid: p.jid,
              type: 'participant',
              isAdmin: false,
              isSuperAdmin: false,
              phoneNumber: p.phoneJid
            })
          }
        }
        break

      case 'remove':
        metadata.participants = metadata.participants.filter((mp) => !targetJids.has(mp.jid))
        break

      case 'promote':
        for (const mp of metadata.participants) {
          if (targetJids.has(mp.jid)) {
            mp.isAdmin = true
            mp.type = 'admin'
          }
        }
        break

      case 'demote':
        for (const mp of metadata.participants) {
          if (targetJids.has(mp.jid)) {
            mp.isAdmin = false
            mp.type = 'participant'
          }
        }
        break
    }
  })
}

export function groupEventHandler(client) {
  client.on('group', async (event) => {
    const jid = event?.groupJid || event?.chatJid
    if (!jid) return

    // Pastikan metadata grup sudah di-fetch jika belum ada di cache
    if (!hasGroupMetadata(jid)) {
      await getGroupMetadata(jid, client).catch(() => null)
    }

    const action = String(event?.action || '').toLowerCase()
    const participants = event?.participants || []

    if (PARTICIPANT_ACTIONS.has(action) && participants.length) {
      const patched = patchParticipants(jid, action, participants)
      if (patched) {
        console.log(chalk.blue(`[GROUP CACHE] Update peserta (${action}) di ${jid}`))
      }

      // Jalankan handler Welcome / Left jika ada member masuk atau keluar
      if (action === 'add' || action === 'remove') {
        handleGroupParticipant(event, client).catch((err) => {
          console.error(chalk.red('[GROUP PARTICIPANT] Error:'), err?.message || err)
        })
      }

      if (patched) return
    }

    const needsFullRefresh = GROUP_METADATA_EVENTS_NEEDING_REFRESH.has(action)
    invalidateGroupMetadata(jid)
    await getGroupMetadata(jid, client, { force: needsFullRefresh })
    console.log(chalk.blue(`[GROUP CACHE] Refresh metadata (${action || 'update'}) di ${jid}`))
  })
}


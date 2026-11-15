// db/contacts.js

import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import chalk from 'chalk'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STORE_DIR = path.join(__dirname, '..', 'store')
const dbPath = path.join(STORE_DIR, 'contacts.db')

if (!fs.existsSync(STORE_DIR)) fs.mkdirSync(STORE_DIR, { recursive: true })

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('synchronous = NORMAL')
db.pragma('cache_size = -1000')
db.pragma('journal_size_limit = 4194304')
db.pragma('mmap_size = 0')

db.exec(`
  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lid_jid TEXT UNIQUE NOT NULL,
    pn_jid TEXT UNIQUE NOT NULL,
    push_name TEXT DEFAULT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )
`)

const stmtFindByLid = db.prepare('SELECT * FROM contacts WHERE lid_jid = ?')
const stmtFindByPn = db.prepare('SELECT * FROM contacts WHERE pn_jid = ?')
const stmtInsert = db.prepare(`
  INSERT INTO contacts (lid_jid, pn_jid, push_name, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?)
`)
const stmtUpdateName = db.prepare('UPDATE contacts SET push_name = ?, updated_at = ? WHERE id = ?')

class LRU extends Map {
  constructor(maxSize = 500) {
    super()
    this.maxSize = maxSize
  }
  get(key) {
    if (!super.has(key)) return undefined
    const val = super.get(key)
    super.delete(key)
    super.set(key, val)
    return val
  }
  set(key, val) {
    if (super.has(key)) super.delete(key)
    super.set(key, val)
    if (this.size > this.maxSize) {
      this.delete(this.keys().next().value)
    }
    return this
  }
}

const contactCache = new LRU(500)

function cacheContact(row) {
  if (!row) return null
  if (row.lid_jid) contactCache.set(row.lid_jid, row)
  if (row.pn_jid) contactCache.set(row.pn_jid, row)
  return row
}

export function findContact(jid) {
  if (!jid) return null
  if (contactCache.has(jid)) return contactCache.get(jid)

  const row = (jid.endsWith('@lid') ? stmtFindByLid.get(jid) : stmtFindByPn.get(jid)) ?? null
  return cacheContact(row)
}

export function getPnJidByLid(lidJid) {
  if (!lidJid || !lidJid.endsWith('@lid')) return lidJid
  return findContact(lidJid)?.pn_jid ?? lidJid
}

export function saveOrUpdateContact({ lidJid, pnJid, pushName }) {
  if (!lidJid || !pnJid) return null

  const cleanName = pushName?.trim() || null
  const now = Math.floor(Date.now() / 1000)

  const existing = findContact(lidJid) ?? findContact(pnJid)

  if (!existing) {
    try {
      const info = stmtInsert.run(lidJid, pnJid, cleanName, now, now)
      cacheContact({
        id: info.lastInsertRowid,
        lid_jid: lidJid,
        pn_jid: pnJid,
        push_name: cleanName,
        created_at: now,
        updated_at: now
      })
      console.log(chalk.green(`[CONTACT] Simpan baru: ${cleanName || '(No Name)'} — ${pnJid}`))
      return { id: info.lastInsertRowid, created: true }
    } catch (err) {
      console.error(chalk.red('[CONTACT INSERT ERROR]'), err.message)
      return null
    }
  }

  if (cleanName && cleanName !== existing.push_name) {
    stmtUpdateName.run(cleanName, now, existing.id)
    existing.push_name = cleanName
    existing.updated_at = now
    return { id: existing.id, updated: true }
  }

  return { id: existing.id }
}

export { db as contactsDb }


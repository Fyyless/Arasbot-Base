import { groupDb as db } from './group.js'

db.exec(`
  CREATE TABLE IF NOT EXISTS group_badwords (
    jid_group TEXT NOT NULL,
    word TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (jid_group, word)
  );

  CREATE TABLE IF NOT EXISTS badword_warnings (
    jid_group TEXT NOT NULL,
    sender TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (jid_group, sender)
  );
`)

// Tidak ada kata terlarang bawaan (murni berdasarkan kata yang didaftarkan grup)
export const DEFAULT_BADWORDS = []

// LRU bounded cache untuk mencegah kebocoran memori (memory leak)
class LRU extends Map {
  constructor(maxSize = 200) {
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

const customBadwordsCache = new LRU(200)
const warningsCache = new LRU(500)

const stmtGetCustomWords = db.prepare('SELECT word FROM group_badwords WHERE jid_group = ?')
const stmtAddCustomWord = db.prepare('INSERT OR IGNORE INTO group_badwords (jid_group, word, created_at) VALUES (?, ?, unixepoch())')
const stmtRemoveCustomWord = db.prepare('DELETE FROM group_badwords WHERE jid_group = ? AND word = ?')

export function getCustomBadwords(jid) {
  if (!jid?.endsWith('@g.us')) return []
  if (customBadwordsCache.has(jid)) return customBadwordsCache.get(jid)

  const rows = stmtGetCustomWords.all(jid)
  const words = rows.map((r) => r.word.toLowerCase())
  customBadwordsCache.set(jid, words)
  return words
}

export const getGroupBadwords = getCustomBadwords

export function addCustomBadword(jid, word) {
  const cleanWord = String(word || '').trim().toLowerCase()
  if (!cleanWord || !jid?.endsWith('@g.us')) return false

  const info = stmtAddCustomWord.run(jid, cleanWord)
  customBadwordsCache.delete(jid)
  return info.changes > 0
}

export function removeCustomBadword(jid, word) {
  const cleanWord = String(word || '').trim().toLowerCase()
  if (!cleanWord || !jid?.endsWith('@g.us')) return false

  const changes = stmtRemoveCustomWord.run(jid, cleanWord).changes
  customBadwordsCache.delete(jid)
  return changes > 0
}

/**
 * Memeriksa apakah teks mengandung kata terlarang grup
 * @returns {{ status: boolean, words: string[] }}
 */
export function isBadword(jid, text) {
  if (!text || typeof text !== 'string') return { status: false, words: [] }

  const customWords = getCustomBadwords(jid)
  if (!customWords.length) return { status: false, words: [] }

  const cleanText = text.toLowerCase()
  const matchedWords = []

  for (const word of customWords) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(^|\\s|[.,!?;:_\\-])${escaped}($|\\s|[.,!?;:_\\-])`, 'i')
    if (regex.test(cleanText) || cleanText.includes(word)) {
      matchedWords.push(word)
    }
  }

  return {
    status: matchedWords.length > 0,
    words: matchedWords
  }
}

const stmtGetWarning = db.prepare('SELECT count FROM badword_warnings WHERE jid_group = ? AND sender = ?')
const stmtUpsertWarning = db.prepare(`
  INSERT INTO badword_warnings (jid_group, sender, count, updated_at)
  VALUES (?, ?, ?, unixepoch())
  ON CONFLICT(jid_group, sender) DO UPDATE SET
    count = excluded.count,
    updated_at = excluded.updated_at
`)
const stmtResetWarning = db.prepare('DELETE FROM badword_warnings WHERE jid_group = ? AND sender = ?')

export function addBadwordWarning(jid, sender) {
  const cacheKey = `${jid}:${sender}`
  let count = warningsCache.get(cacheKey)

  if (count === undefined) {
    const row = stmtGetWarning.get(jid, sender)
    count = row?.count || 0
  }

  count += 1
  stmtUpsertWarning.run(jid, sender, count)
  warningsCache.set(cacheKey, count)
  return count
}

export function resetBadwordWarning(jid, sender) {
  const cacheKey = `${jid}:${sender}`
  stmtResetWarning.run(jid, sender)
  warningsCache.delete(cacheKey)
}

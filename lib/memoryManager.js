// lib/memoryManager.js

import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import chalk from 'chalk'
import sharp from 'sharp'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.join(__dirname, '..')
const SESSION_DB_PATH = path.join(ROOT_DIR, 'session', 'session.sqlite')

/**
 * Melakukan optimasi memori menyeluruh:
 * 1. Checkpoint WAL SQLite (TRUNCATE) langsung via koneksi aktif -> Mengembalikan file -wal ke 0 byte tanpa lag
 * 2. PRAGMA optimize
 * 3. Melepaskan residual cache sharp/libvips
 * 4. Menjalankan Garbage Collector V8 (jika flag --expose-gc aktif)
 * 
 * @returns {Promise<{ before: NodeJS.MemoryUsage, after: NodeJS.MemoryUsage, freed: { rss: number, heap: number } }>}
 */
export async function runMemoryCleanup() {
  const before = process.memoryUsage()

  // 1. Checkpoint WAL pada database yang sudah aktif di memori
  const activeDbs = []

  try {
    const { groupDb } = await import('../db/group.js')
    if (groupDb) activeDbs.push(groupDb)
  } catch {}

  try {
    const { contactsDb } = await import('../db/contacts.js')
    if (contactsDb) activeDbs.push(contactsDb)
  } catch {}

  try {
    const { thumbnailsDb } = await import('../db/thumbnails.js')
    if (thumbnailsDb) activeDbs.push(thumbnailsDb)
  } catch {}

  try {
    const { db: crmDb } = await import('./crmstore.js')
    if (crmDb) activeDbs.push(crmDb)
  } catch {}

  try {
    const { rpgDb } = await import('../db/rpg.js')
    if (rpgDb) activeDbs.push(rpgDb)
  } catch {}

  for (const db of activeDbs) {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)')
      db.pragma('optimize')
    } catch {}
  }

  // Checkpoint session.sqlite
  if (fs.existsSync(SESSION_DB_PATH)) {
    try {
      const sdb = new Database(SESSION_DB_PATH, { fileMustExist: true })
      try {
        sdb.pragma('wal_checkpoint(TRUNCATE)')
        sdb.pragma('optimize')
      } finally {
        sdb.close()
      }
    } catch {}
  }

  // 2. Pastikan cache sharp non-aktif
  try {
    sharp.cache(false)
  } catch {}

  // 3. Panggil V8 Garbage Collection jika tersedia
  if (typeof global.gc === 'function') {
    try {
      global.gc()
    } catch {}
  }

  const after = process.memoryUsage()
  const freedRss = before.rss - after.rss
  const freedHeap = before.heapUsed - after.heapUsed

  return {
    before,
    after,
    freed: {
      rss: freedRss,
      heap: freedHeap
    }
  }
}

let isAutoCleanerStarted = false

/**
 * Memulai auto-cleaner berkala di latar belakang (tiap 15 menit, unref agar tidak menahan proses)
 */
export function initMemoryManager(intervalMs = 15 * 60 * 1000) {
  if (isAutoCleanerStarted) return
  isAutoCleanerStarted = true

  const timer = setInterval(async () => {
    try {
      const { freed } = await runMemoryCleanup()
      if (freed.rss > 0 || freed.heap > 0) {
        console.log(chalk.gray(`[MEMORY AUTO-CLEAN] Berhasil memangkas WAL SQLite & Heap (RSS freed: ${(freed.rss / 1024 / 1024).toFixed(2)} MB)`))
      }
    } catch {}
  }, intervalMs)

  timer.unref()
  console.log(chalk.cyan(`[MEMORY] Auto-cleaner aktif (Interval: ${Math.round(intervalMs / 60000)} menit, WAL Checkpoint: TRUNCATE)`))
}

// db/group.js

import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STORE_DIR = path.join(__dirname, '..', 'store')
const dbPath = path.join(STORE_DIR, 'group.db')

if (!fs.existsSync(STORE_DIR)) fs.mkdirSync(STORE_DIR, { recursive: true })

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('synchronous = NORMAL')
db.pragma('cache_size = -2000')
db.pragma('journal_size_limit = 4194304')
db.pragma('mmap_size = 0')

db.exec(`
  CREATE TABLE IF NOT EXISTS group_features (
    jid_group TEXT NOT NULL,
    feature TEXT NOT NULL,
    status INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (jid_group, feature)
  );

  CREATE TABLE IF NOT EXISTS antilink_limits (
    jid_group TEXT NOT NULL,
    sender TEXT NOT NULL,
    type TEXT NOT NULL,
    date_text TEXT,
    count INTEGER NOT NULL DEFAULT 0,
    last_time INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (jid_group, sender, type)
  );

  CREATE TABLE IF NOT EXISTS group_greetings (
    jid_group TEXT PRIMARY KEY,
    welcome_text TEXT,
    left_text TEXT,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS group_schedules (
    jid_group TEXT PRIMARY KEY,
    open_time TEXT DEFAULT NULL,
    close_time TEXT DEFAULT NULL,
    updated_at INTEGER NOT NULL
  );
`)

export const AVAILABLE_FEATURES = {
  // Antilink (Semua Link)
  antilink: {
    name: 'Anti-Link',
    description: 'Hapus pesan kalau ada link',
    default: 0
  },
  antilinkv2: {
    name: 'Anti-Link V2',
    description: 'Hapus pesan + kick user kalau ada link',
    default: 0
  },
  antilinkv3: {
    name: 'Anti-Link V3',
    description: '3x kirim link masih aman (reaksi emoji), selebihnya dihapus (reset 00:00 WIB)',
    default: 0
  },
  antilinkv4: {
    name: 'Anti-Link V4',
    description: 'Batas kirim link 1x per 8 jam, lebih dari itu dihapus',
    default: 0
  },

  // Antilink WA (Grup WhatsApp)
  antilinkwa: {
    name: 'Anti-Link WA',
    description: 'Hapus pesan link grup WhatsApp',
    default: 0
  },
  antilinkwav2: {
    name: 'Anti-Link WA V2',
    description: 'Hapus pesan + kick user kalau kirim link grup WA',
    default: 0
  },
  antilinkwav3: {
    name: 'Anti-Link WA V3',
    description: 'Batas harian 3x kirim link grup WA, selebihnya dihapus',
    default: 0
  },
  antilinkwav4: {
    name: 'Anti-Link WA V4',
    description: 'Batas kirim link grup WA 1x per 8 jam',
    default: 0
  },
  antilinkwav5: {
    name: 'Anti-Link WA V5',
    description: 'Batas kirim link grup WA 1x per 24 jam',
    default: 0
  },

  // Antilink Saluran / Channel
  antilinkch: {
    name: 'Anti-Link Channel',
    description: 'Hapus pesan link channel/saluran WhatsApp',
    default: 0
  },
  antilinkchv2: {
    name: 'Anti-Link Channel V2',
    description: 'Hapus pesan + kick user kalau kirim link channel WA',
    default: 0
  },

  // Pengawasan Grup Lainnya
  antibot: {
    name: 'Anti-Bot',
    description: 'Hapus pesan + kick bot WhatsApp lain yang terdeteksi',
    default: 0
  },
  antihidetag: {
    name: 'Anti-Hidetag',
    description: 'Hapus pesan yang mengandung hidetag',
    default: 0
  },
  antihidetagv2: {
    name: 'Anti-Hidetag V2',
    description: 'Hapus pesan hidetag + kick pengirim',
    default: 0
  },
  antiswgc: {
    name: 'Anti-Status Tag Grup',
    description: 'Hapus pesan spam tag status grup (groupStatusMessageV2)',
    default: 0
  },
  antiswgcv2: {
    name: 'Anti-Status Tag Grup V2',
    description: 'Hapus spam tag status grup + kick pengirim',
    default: 0
  },
  antitagsw: {
    name: 'Anti-Tag Status WA',
    description: 'Hapus pesan tag status WhatsApp',
    default: 0
  },
  antitagswv2: {
    name: 'Anti-Tag Status WA V2',
    description: 'Hapus pesan tag status WA + kick pengirim',
    default: 0
  },
  badword: {
    name: 'Anti-Badword',
    description: 'Hapus pesan yang mengandung kata kasar',
    default: 0
  },
  badwordv2: {
    name: 'Anti-Badword V2',
    description: 'Peringatan kata kasar 3x, pelanggaran ke-3 di-kick',
    default: 0
  },
  badwordv3: {
    name: 'Anti-Badword V3',
    description: 'Hapus pesan kata kasar langsung kick pengirim',
    default: 0
  },
  onlyadmin: {
    name: 'Only Admin',
    description: 'Hanya admin yang bisa menggunakan perintah bot di grup',
    default: 0
  },
  welcome: {
    name: 'Welcome',
    description: 'Kirim sambutan teks + button saat member baru bergabung',
    default: 0
  },
  welcomeimg: {
    name: 'Welcome Image',
    description: 'Kirim sambutan gambar + button saat member baru bergabung',
    default: 0
  },
  welcomevid: {
    name: 'Welcome Video',
    description: 'Kirim sambutan video + button saat member baru bergabung',
    default: 0
  },
  left: {
    name: 'Left / Goodbye',
    description: 'Kirim ucapan perpisahan teks + button saat member keluar',
    default: 0
  },
  leftimg: {
    name: 'Left Image',
    description: 'Kirim ucapan perpisahan gambar + button saat member keluar',
    default: 0
  },
  leftvid: {
    name: 'Left Video',
    description: 'Kirim ucapan perpisahan video + button saat member keluar',
    default: 0
  },
  waktusholat: {
    name: 'Waktu Sholat',
    description: 'Pengingat & adzan otomatis saat waktu sholat tiba (Subuh, Dhuha, Dzuhur, Ashar, Maghrib, Isya)',
    default: 0
  }
}

// LRU bounded cache untuk mencegah memory leak
class LRU extends Map {
  constructor(maxSize = 300) {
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

// In-Memory Cache untuk status fitur grup (dibatasi 300 grup aktif)
const groupFeaturesCache = new LRU(300)

const stmtSelectAllByGroup = db.prepare('SELECT feature, status FROM group_features WHERE jid_group = ?')
const stmtUpsertFeature = db.prepare(`
  INSERT INTO group_features (jid_group, feature, status, updated_at)
  VALUES (?, ?, ?, unixepoch())
  ON CONFLICT(jid_group, feature) DO UPDATE SET
    status = excluded.status,
    updated_at = excluded.updated_at
`)

export function loadGroupFeatures(jid) {
  if (!jid?.endsWith('@g.us')) return new Map()
  if (groupFeaturesCache.has(jid)) return groupFeaturesCache.get(jid)

  const rows = stmtSelectAllByGroup.all(jid)
  const map = new Map()
  for (const row of rows) {
    map.set(row.feature, row.status)
  }
  groupFeaturesCache.set(jid, map)
  return map
}

export function isGroupFeatureEnabled(jid, feature) {
  if (!jid?.endsWith('@g.us') || !feature) return false
  const map = loadGroupFeatures(jid)
  if (map.has(feature)) {
    return map.get(feature) === 1
  }
  return (AVAILABLE_FEATURES[feature]?.default ?? 0) === 1
}

export function setGroupFeature(jid, feature, enabled) {
  if (!jid?.endsWith('@g.us') || !feature) return false
  const status = enabled ? 1 : 0
  stmtUpsertFeature.run(jid, feature, status)

  const map = loadGroupFeatures(jid)
  map.set(feature, status)
  return true
}

export function getAllGroupFeatures(jid) {
  const map = loadGroupFeatures(jid)
  const result = {}
  for (const [key, meta] of Object.entries(AVAILABLE_FEATURES)) {
    const val = map.has(key) ? map.get(key) : meta.default
    result[key] = {
      ...meta,
      enabled: val === 1
    }
  }
  return result
}

const stmtGetGroupsWithFeature = db.prepare('SELECT jid_group FROM group_features WHERE feature = ? AND status = 1')

export function getGroupsWithFeature(feature) {
  const rows = stmtGetGroupsWithFeature.all(feature)
  return rows.map((r) => r.jid_group)
}

// Helper Waktu & Limit Antilink
const EIGHT_HOURS = 8 * 60 * 60 * 1000
const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000

export function getJakartaDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())
}

export function msToHMS(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = String(Math.floor(total / 3600)).padStart(2, '0')
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
  const s = String(total % 60).padStart(2, '0')
  return `${h}:${m}:${s}`
}

const stmtGetLimit = db.prepare('SELECT date_text, count, last_time FROM antilink_limits WHERE jid_group = ? AND sender = ? AND type = ?')
const stmtUpsertLimitV3 = db.prepare(`
  INSERT INTO antilink_limits (jid_group, sender, type, date_text, count, last_time)
  VALUES (?, ?, ?, ?, ?, unixepoch())
  ON CONFLICT(jid_group, sender, type) DO UPDATE SET
    date_text = excluded.date_text,
    count = excluded.count,
    last_time = excluded.last_time
`)

const stmtUpsertLimitTime = db.prepare(`
  INSERT INTO antilink_limits (jid_group, sender, type, date_text, count, last_time)
  VALUES (?, ?, ?, NULL, 0, ?)
  ON CONFLICT(jid_group, sender, type) DO UPDATE SET
    last_time = excluded.last_time
`)

/**
 * Limit Antilink V3 & WAV3 (Batas 3x per hari, reset 00:00 WIB)
 */
export function addAntiLinkV3Limit(jid, sender, type = 'antilinkv3') {
  const today = getJakartaDate()
  const row = stmtGetLimit.get(jid, sender, type)

  let newCount = 1
  if (row && row.date_text === today) {
    newCount = (row.count || 0) + 1
  }

  stmtUpsertLimitV3.run(jid, sender, type, today, newCount)
  return newCount
}

/**
 * Limit Antilink V4 & WAV4 (Batas 1x per 8 jam)
 */
export function checkAntiLinkV4Limit(jid, sender, type = 'antilinkv4') {
  const now = Date.now()
  const row = stmtGetLimit.get(jid, sender, type)
  const lastTime = row?.last_time || 0

  if (!row || now - lastTime >= EIGHT_HOURS) {
    stmtUpsertLimitTime.run(jid, sender, type, now)
    return {
      allowed: true,
      remaining: 0
    }
  }

  return {
    allowed: false,
    remaining: EIGHT_HOURS - (now - lastTime)
  }
}

/**
 * Limit Antilink WAV5 (Batas 1x per 24 jam)
 */
export function checkAntiLinkV5Limit(jid, sender, type = 'antilinkwav5') {
  const now = Date.now()
  const row = stmtGetLimit.get(jid, sender, type)
  const lastTime = row?.last_time || 0

  if (!row || now - lastTime >= TWENTY_FOUR_HOURS) {
    stmtUpsertLimitTime.run(jid, sender, type, now)
    return {
      allowed: true,
      remaining: 0
    }
  }

  return {
    allowed: false,
    remaining: TWENTY_FOUR_HOURS - (now - lastTime)
  }
}

/**
 * Pengaturan Sambutan (Welcome) dan Perpisahan (Left) Grup
 */
const greetingsCache = new LRU(200)

const stmtGetGreeting = db.prepare('SELECT welcome_text, left_text FROM group_greetings WHERE jid_group = ?')
const stmtSetWelcome = db.prepare(`
  INSERT INTO group_greetings (jid_group, welcome_text, updated_at)
  VALUES (?, ?, unixepoch())
  ON CONFLICT(jid_group) DO UPDATE SET
    welcome_text = excluded.welcome_text,
    updated_at = excluded.updated_at
`)
const stmtSetLeft = db.prepare(`
  INSERT INTO group_greetings (jid_group, left_text, updated_at)
  VALUES (?, ?, unixepoch())
  ON CONFLICT(jid_group) DO UPDATE SET
    left_text = excluded.left_text,
    updated_at = excluded.updated_at
`)

export function getGroupGreeting(jid) {
  if (!jid?.endsWith('@g.us')) return null
  if (greetingsCache.has(jid)) return greetingsCache.get(jid)

  const row = stmtGetGreeting.get(jid) || { welcome_text: null, left_text: null }
  greetingsCache.set(jid, row)
  return row
}

export function setGroupWelcome(jid, text) {
  if (!jid?.endsWith('@g.us')) return false
  stmtSetWelcome.run(jid, text)
  greetingsCache.delete(jid)
  return true
}

export function setGroupLeft(jid, text) {
  if (!jid?.endsWith('@g.us')) return false
  stmtSetLeft.run(jid, text)
  greetingsCache.delete(jid)
  return true
}

/**
 * Pengaturan Jadwal Otomatis Buka & Tutup Grup
 */
const schedulesCache = new LRU(200)

const stmtGetSchedule = db.prepare('SELECT open_time, close_time FROM group_schedules WHERE jid_group = ?')
const stmtSetOpenSchedule = db.prepare(`
  INSERT INTO group_schedules (jid_group, open_time, updated_at)
  VALUES (?, ?, unixepoch())
  ON CONFLICT(jid_group) DO UPDATE SET
    open_time = excluded.open_time,
    updated_at = excluded.updated_at
`)
const stmtSetCloseSchedule = db.prepare(`
  INSERT INTO group_schedules (jid_group, close_time, updated_at)
  VALUES (?, ?, unixepoch())
  ON CONFLICT(jid_group) DO UPDATE SET
    close_time = excluded.close_time,
    updated_at = excluded.updated_at
`)
const stmtGetAllActiveSchedules = db.prepare(`
  SELECT jid_group, open_time, close_time FROM group_schedules
  WHERE open_time IS NOT NULL OR close_time IS NOT NULL
`)

export function getGroupSchedule(jid) {
  if (!jid?.endsWith('@g.us')) return { open_time: null, close_time: null }
  if (schedulesCache.has(jid)) return schedulesCache.get(jid)

  const row = stmtGetSchedule.get(jid) || { open_time: null, close_time: null }
  schedulesCache.set(jid, row)
  return row
}

export function setGroupOpenSchedule(jid, timeStr) {
  if (!jid?.endsWith('@g.us')) return false
  stmtSetOpenSchedule.run(jid, timeStr || null)
  schedulesCache.delete(jid)
  return true
}

export function setGroupCloseSchedule(jid, timeStr) {
  if (!jid?.endsWith('@g.us')) return false
  stmtSetCloseSchedule.run(jid, timeStr || null)
  schedulesCache.delete(jid)
  return true
}

export function getAllActiveGroupSchedules() {
  return stmtGetAllActiveSchedules.all()
}

export { db as groupDb }


// db/rpg.js

import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import {
  CLASSES,
  EVOLVED_CLASSES,
  TOOL_TIERS,
  TOOL_SLOTS,
  DAILY_QUEST_POOL,
  DAILY_QUEST_GRAND_BONUS,
  WORLD_MAPS,
  expRequiredForLevel
} from '../lib/rpg/catalog.js'
import { findContact } from './contacts.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STORE_DIR = path.join(__dirname, '..', 'store')
const dbPath = path.join(STORE_DIR, 'rpg.db')

if (!fs.existsSync(STORE_DIR)) fs.mkdirSync(STORE_DIR, { recursive: true })

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('synchronous = NORMAL')
db.pragma('cache_size = -2000')
db.pragma('journal_size_limit = 4194304')
db.pragma('mmap_size = 0')

db.exec(`
  CREATE TABLE IF NOT EXISTS rpg_players (
    jid TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'warrior',
    level INTEGER NOT NULL DEFAULT 1,
    exp INTEGER NOT NULL DEFAULT 0,
    hp INTEGER NOT NULL DEFAULT 150,
    max_hp INTEGER NOT NULL DEFAULT 150,
    stamina INTEGER NOT NULL DEFAULT 100,
    max_stamina INTEGER NOT NULL DEFAULT 100,
    atk INTEGER NOT NULL DEFAULT 16,
    def INTEGER NOT NULL DEFAULT 14,
    crit INTEGER NOT NULL DEFAULT 8,
    gold INTEGER NOT NULL DEFAULT 1000,
    bank INTEGER NOT NULL DEFAULT 0,
    active_pet TEXT DEFAULT NULL,
    jail_until INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    dungeon_clears INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rpg_tools (
    jid TEXT NOT NULL,
    slot TEXT NOT NULL,
    tier INTEGER NOT NULL DEFAULT 1,
    level INTEGER NOT NULL DEFAULT 0,
    durability INTEGER NOT NULL DEFAULT 60,
    max_dur INTEGER NOT NULL DEFAULT 60,
    PRIMARY KEY (jid, slot)
  );

  CREATE TABLE IF NOT EXISTS rpg_inventory (
    jid TEXT NOT NULL,
    item_id TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (jid, item_id)
  );

  CREATE TABLE IF NOT EXISTS rpg_pets (
    jid TEXT NOT NULL,
    pet_id TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    exp INTEGER NOT NULL DEFAULT 0,
    hunger INTEGER NOT NULL DEFAULT 100,
    PRIMARY KEY (jid, pet_id)
  );

  CREATE TABLE IF NOT EXISTS rpg_cooldowns (
    jid TEXT NOT NULL,
    action TEXT NOT NULL,
    last_time INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (jid, action)
  );

  CREATE TABLE IF NOT EXISTS rpg_quests (
    jid TEXT NOT NULL,
    date_key TEXT NOT NULL,
    quests_json TEXT NOT NULL,
    bonus_claimed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (jid, date_key)
  );

  CREATE TABLE IF NOT EXISTS rpg_garden (
    jid TEXT NOT NULL,
    plot_id INTEGER NOT NULL,
    seed_id TEXT NOT NULL,
    planted_at INTEGER NOT NULL,
    ready_at INTEGER NOT NULL,
    PRIMARY KEY (jid, plot_id)
  );
`)

// Migrasi aman kolom baru pada rpg_players (idempotent)
const playerCols = new Set(db.prepare('PRAGMA table_info(rpg_players)').all().map((c) => c.name))
if (!playerCols.has('rebirth')) {
  db.exec('ALTER TABLE rpg_players ADD COLUMN rebirth INTEGER NOT NULL DEFAULT 0')
}
if (!playerCols.has('garden_slots')) {
  db.exec('ALTER TABLE rpg_players ADD COLUMN garden_slots INTEGER NOT NULL DEFAULT 2')
}
if (!playerCols.has('current_map')) {
  db.exec("ALTER TABLE rpg_players ADD COLUMN current_map TEXT NOT NULL DEFAULT 'desa_awal'")
}
if (!playerCols.has('defeated_bosses')) {
  db.exec("ALTER TABLE rpg_players ADD COLUMN defeated_bosses TEXT NOT NULL DEFAULT '[]'")
}

// LRU Cache untuk profil player aktif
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

const playerCache = new LRU(300)

// Prepared Statements
const stmtGetPlayer = db.prepare('SELECT * FROM rpg_players WHERE jid = ?')
const stmtInsertPlayer = db.prepare(`
  INSERT INTO rpg_players (
    jid, name, role, level, exp, hp, max_hp, stamina, max_stamina,
    atk, def, crit, gold, bank, active_pet, jail_until, wins, dungeon_clears,
    created_at, updated_at
  ) VALUES (
    @jid, @name, @role, 1, 0, @hp, @max_hp, @stamina, @max_stamina,
    @atk, @def, @crit, 1000, 0, NULL, 0, 0, 0,
    unixepoch(), unixepoch()
  )
`)

const stmtGetTools = db.prepare('SELECT * FROM rpg_tools WHERE jid = ?')
const stmtUpsertTool = db.prepare(`
  INSERT INTO rpg_tools (jid, slot, tier, level, durability, max_dur)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(jid, slot) DO UPDATE SET
    tier = excluded.tier,
    level = excluded.level,
    durability = excluded.durability,
    max_dur = excluded.max_dur
`)

const stmtGetInventory = db.prepare('SELECT item_id, amount FROM rpg_inventory WHERE jid = ? AND amount > 0 ORDER BY item_id ASC')
const stmtGetItemCount = db.prepare('SELECT amount FROM rpg_inventory WHERE jid = ? AND item_id = ?')
const stmtUpsertItem = db.prepare(`
  INSERT INTO rpg_inventory (jid, item_id, amount)
  VALUES (?, ?, ?)
  ON CONFLICT(jid, item_id) DO UPDATE SET
    amount = MAX(0, rpg_inventory.amount + excluded.amount)
`)
const stmtDeleteZeroItems = db.prepare('DELETE FROM rpg_inventory WHERE jid = ? AND amount <= 0')

const stmtGetPets = db.prepare('SELECT * FROM rpg_pets WHERE jid = ?')
const stmtGetPet = db.prepare('SELECT * FROM rpg_pets WHERE jid = ? AND pet_id = ?')
const stmtUpsertPet = db.prepare(`
  INSERT INTO rpg_pets (jid, pet_id, level, exp, hunger)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(jid, pet_id) DO UPDATE SET
    level = excluded.level,
    exp = excluded.exp,
    hunger = excluded.hunger
`)

const stmtGetCooldown = db.prepare('SELECT last_time FROM rpg_cooldowns WHERE jid = ? AND action = ?')
const stmtSetCooldown = db.prepare(`
  INSERT INTO rpg_cooldowns (jid, action, last_time)
  VALUES (?, ?, ?)
  ON CONFLICT(jid, action) DO UPDATE SET
    last_time = excluded.last_time
`)

export function resolveRpgJid(jid) {
  if (!jid) return null
  const clean = String(jid).trim().split('/')[0].replace(/:\d+(?=@)/, '')
  const normalized = clean.includes('@') ? clean : `${clean}@s.whatsapp.net`
  if (stmtGetPlayer.get(normalized)) return normalized

  const contact = findContact(normalized)
  if (contact) {
    const alt = normalized.endsWith('@lid') ? contact.pn_jid : contact.lid_jid
    if (alt && stmtGetPlayer.get(alt)) return alt
    if (normalized.endsWith('@lid') && contact.pn_jid) return contact.pn_jid
  }
  return normalized
}

export function getPlayer(jid) {
  const canonical = resolveRpgJid(jid)
  if (!canonical) return null
  if (playerCache.has(canonical)) return { ...playerCache.get(canonical) }
  const row = stmtGetPlayer.get(canonical)
  if (row) playerCache.set(canonical, row)
  return row ? { ...row } : null
}

const txRegisterPlayer = db.transaction((jid, name, roleKey) => {
  const cls = CLASSES[roleKey] || CLASSES.warrior
  stmtInsertPlayer.run({
    jid,
    name: String(name || 'Adventurer').slice(0, 28),
    role: cls.id,
    hp: cls.base.hp,
    max_hp: cls.base.hp,
    stamina: cls.base.stamina,
    max_stamina: cls.base.stamina,
    atk: cls.base.atk,
    def: cls.base.def,
    crit: cls.base.crit
  })

  // Berikan semua alat dasar Tier 1 (Kayu)
  const tier1 = TOOL_TIERS[1]
  for (const slot of Object.keys(TOOL_SLOTS)) {
    stmtUpsertTool.run(jid, slot, 1, 0, tier1.maxDur, tier1.maxDur)
  }

  // Starter Pack Items
  stmtUpsertItem.run(jid, 'potion', 5)
  stmtUpsertItem.run(jid, 'energy_drink', 3)
  stmtUpsertItem.run(jid, 'bait', 15)
  stmtUpsertItem.run(jid, 'common_crate', 1)

  playerCache.delete(jid)
  return stmtGetPlayer.get(jid)
})

export function registerPlayer(jid, name, roleKey = 'warrior') {
  const canonical = resolveRpgJid(jid)
  const existing = getPlayer(canonical)
  if (existing) return existing
  return txRegisterPlayer(canonical, name, roleKey)
}

export function updatePlayer(jid, updates = {}) {
  const canonical = resolveRpgJid(jid)
  const current = getPlayer(canonical)
  if (!current) return null

  const allowedKeys = [
    'name', 'role', 'level', 'exp', 'hp', 'max_hp', 'stamina', 'max_stamina',
    'atk', 'def', 'crit', 'gold', 'bank', 'active_pet', 'jail_until', 'wins', 'dungeon_clears',
    'rebirth', 'garden_slots', 'current_map', 'defeated_bosses'
  ]
  const sets = []
  const vals = []

  for (const [k, v] of Object.entries(updates)) {
    if (allowedKeys.includes(k) && v !== undefined) {
      sets.push(`${k} = ?`)
      vals.push(v)
    }
  }

  if (sets.length === 0) return current

  sets.push('updated_at = unixepoch()')
  vals.push(canonical)

  db.prepare(`UPDATE rpg_players SET ${sets.join(', ')} WHERE jid = ?`).run(...vals)
  playerCache.delete(canonical)
  return getPlayer(canonical)
}

export function getPlayerTools(jid) {
  const canonical = resolveRpgJid(jid)
  const rows = stmtGetTools.all(canonical)
  const tools = {}
  const tier1 = TOOL_TIERS[1]

  for (const slot of Object.keys(TOOL_SLOTS)) {
    const found = rows.find((r) => r.slot === slot)
    if (found) {
      tools[slot] = found
    } else {
      stmtUpsertTool.run(canonical, slot, 1, 0, tier1.maxDur, tier1.maxDur)
      tools[slot] = { jid: canonical, slot, tier: 1, level: 0, durability: tier1.maxDur, max_dur: tier1.maxDur }
    }
  }
  return tools
}

export function getBankCapacity(level = 1, rebirth = 0) {
  return 25000 + (level * 15000) + ((rebirth || 0) * 25000)
}

/**
 * Mengambil keseluruhan status karakter beserta bonus Equipment (Weapon + Armor), Rebirth, & Pet
 */
export function getPlayerStats(jid) {
  const canonical = resolveRpgJid(jid)
  const player = getPlayer(canonical)
  if (!player) return null

  const baseCls = CLASSES[player.role] || CLASSES.warrior
  const rebirth = player.rebirth || 0
  const evolved = rebirth > 0 ? EVOLVED_CLASSES[player.role] : null
  const cls = evolved
    ? {
        ...baseCls,
        name: evolved.name,
        title: evolved.title,
        emoji: evolved.emoji,
        skill: evolved.skill,
        baseName: baseCls.name
      }
    : baseCls

  const tools = getPlayerTools(canonical)

  const weapon = tools.weapon
  const armor = tools.armor

  const wTier = TOOL_TIERS[weapon.tier] || TOOL_TIERS[1]
  const aTier = TOOL_TIERS[armor.tier] || TOOL_TIERS[1]

  // Jika durability senjata/armor > 0, berikan bonus stat penuh (+12% per level tempaan)
  const wEnhanceMult = 1 + (weapon.level * 0.12)
  const aEnhanceMult = 1 + (armor.level * 0.12)

  const bonusAtk = weapon.durability > 0 ? Math.floor(wTier.weaponAtk * wEnhanceMult) : 0
  const bonusDef = armor.durability > 0 ? Math.floor(aTier.armorDef * aEnhanceMult) : 0
  const bonusHp = armor.durability > 0 ? Math.floor(aTier.armorHp * aEnhanceMult) : 0

  const rebirthStatMult = 1 + (rebirth * 0.12)
  const scaledBaseMaxHp = Math.round(player.max_hp * rebirthStatMult)
  const scaledBaseAtk = Math.round(player.atk * rebirthStatMult)
  const scaledBaseDef = Math.round(player.def * rebirthStatMult)

  const totalMaxHp = scaledBaseMaxHp + bonusHp
  const effectiveHp = Math.min(player.hp, totalMaxHp)

  let activePetObj = null
  if (player.active_pet) {
    activePetObj = stmtGetPet.get(canonical, player.active_pet) || null
  }

  const currentMapId = WORLD_MAPS[player.current_map] ? player.current_map : 'desa_awal'
  const mapInfo = WORLD_MAPS[currentMapId]
  const defeatedBosses = parseDefeatedBosses(player.defeated_bosses)

  return {
    player: {
      ...player,
      rebirth,
      garden_slots: player.garden_slots || 2,
      current_map: currentMapId,
      defeatedBosses,
      hp: effectiveHp
    },
    classInfo: cls,
    baseClassInfo: baseCls,
    mapInfo,
    defeatedBosses,
    rebirth,
    rebirthEcoMult: 1 + (rebirth * 0.15),
    tools,
    bonusAtk,
    bonusDef,
    bonusHp,
    totalAtk: scaledBaseAtk + bonusAtk,
    totalDef: scaledBaseDef + bonusDef,
    totalMaxHp,
    critRate: Math.min(75, player.crit + (rebirth * 2)),
    bankCap: getBankCapacity(player.level, rebirth),
    activePet: activePetObj
  }
}

/**
 * Menambahkan Gold & EXP sekaligus mengecek kenaikan Level (Level Up) otomatis
 */
export function addGoldAndExp(jid, goldDelta = 0, expDelta = 0) {
  const canonical = resolveRpgJid(jid)
  const stats = getPlayerStats(canonical)
  if (!stats) return null

  const { player, classInfo, rebirthEcoMult } = stats
  const goldGain = goldDelta > 0 ? Math.floor(goldDelta * rebirthEcoMult) : Math.floor(goldDelta)
  const expGain = expDelta > 0 ? Math.floor(expDelta * rebirthEcoMult) : Math.floor(expDelta)

  let newGold = Math.max(0, player.gold + goldGain)
  let newExp = Math.max(0, player.exp + expGain)
  let newLevel = player.level
  let newMaxHp = player.max_hp
  let newMaxStamina = player.max_stamina
  let newAtk = player.atk
  let newDef = player.def
  let newHp = player.hp
  let newStamina = player.stamina

  const oldLevel = player.level
  let leveledUp = false

  while (newExp >= expRequiredForLevel(newLevel)) {
    newExp -= expRequiredForLevel(newLevel)
    newLevel += 1
    leveledUp = true

    newMaxHp += classInfo.growth.hp
    newMaxStamina += classInfo.growth.stamina
    newAtk += classInfo.growth.atk
    newDef += classInfo.growth.def
  }

  // Jika naik level, pulihkan HP & Stamina penuh
  if (leveledUp) {
    const tools = getPlayerTools(canonical)
    const armor = tools.armor
    const aTier = TOOL_TIERS[armor.tier] || TOOL_TIERS[1]
    const bonusHp = armor.durability > 0 ? Math.floor(aTier.armorHp * (1 + armor.level * 0.12)) : 0
    newHp = Math.round(newMaxHp * (1 + (player.rebirth * 0.12))) + bonusHp
    newStamina = newMaxStamina
  }

  const updated = updatePlayer(canonical, {
    gold: newGold,
    exp: newExp,
    level: newLevel,
    max_hp: newMaxHp,
    max_stamina: newMaxStamina,
    atk: newAtk,
    def: newDef,
    hp: newHp,
    stamina: newStamina
  })

  return {
    player: updated,
    goldGain,
    expGain,
    leveledUp,
    oldLevel,
    newLevel
  }
}

// ── Inventory Helpers ──
export function getInventory(jid) {
  const canonical = resolveRpgJid(jid)
  return stmtGetInventory.all(canonical)
}

export function getItemCount(jid, itemId) {
  const canonical = resolveRpgJid(jid)
  const row = stmtGetItemCount.get(canonical, itemId)
  return row ? row.amount : 0
}

export function addItem(jid, itemId, amount = 1) {
  const canonical = resolveRpgJid(jid)
  if (!canonical || !itemId || amount === 0) return
  stmtUpsertItem.run(canonical, itemId, Math.floor(amount))
  if (amount < 0) stmtDeleteZeroItems.run(canonical)
}

const txAddItemsBatch = db.transaction((jid, itemsMap = {}) => {
  for (const [itemId, qty] of Object.entries(itemsMap)) {
    if (qty && qty !== 0) {
      stmtUpsertItem.run(jid, itemId, Math.floor(qty))
    }
  }
  stmtDeleteZeroItems.run(jid)
})

export function addItemsBatch(jid, itemsMap = {}) {
  const canonical = resolveRpgJid(jid)
  if (!canonical) return
  return txAddItemsBatch(canonical, itemsMap)
}

// ── Tool Durability, Repair, Upgrade & Enhance ──
export function useToolDurability(jid, slot, loss = 2) {
  const canonical = resolveRpgJid(jid)
  const player = getPlayer(canonical)
  if (!player) return null
  const tools = getPlayerTools(canonical)
  const tool = tools[slot]
  if (!tool) return null

  // Pasif Warrior: 25% peluang tidak mengurangi durability
  let actualLoss = loss
  if (player.role === 'warrior' && Math.random() < 0.25) {
    actualLoss = Math.max(1, loss - 1)
  }

  const newDur = Math.max(0, tool.durability - actualLoss)
  stmtUpsertTool.run(canonical, slot, tool.tier, tool.level, newDur, tool.max_dur)
  return { ...tool, durability: newDur }
}

export function saveTool(jid, slot, tier, level, durability, maxDur) {
  const canonical = resolveRpgJid(jid)
  stmtUpsertTool.run(canonical, slot, tier, level, durability, maxDur)
}

// ── Pet Helpers ──
export function getPets(jid) {
  const canonical = resolveRpgJid(jid)
  return stmtGetPets.all(canonical)
}

export function getPet(jid, petId) {
  const canonical = resolveRpgJid(jid)
  return stmtGetPet.get(canonical, petId) || null
}

export function upsertPet(jid, petId, level = 1, exp = 0, hunger = 100) {
  const canonical = resolveRpgJid(jid)
  stmtUpsertPet.run(canonical, petId, level, exp, Math.min(100, Math.max(0, hunger)))
  return stmtGetPet.get(canonical, petId)
}

// ── Cooldown Helpers ──
export function formatRemainingTime(ms) {
  const totalSec = Math.ceil(Math.max(0, ms) / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  const parts = []
  if (h > 0) parts.push(`${h}j`)
  if (m > 0) parts.push(`${m}m`)
  if (s > 0 || parts.length === 0) parts.push(`${s}d`)
  return parts.join(' ')
}

export function checkRpgCooldown(jid, action, cooldownMs) {
  const canonical = resolveRpgJid(jid)
  const now = Date.now()
  const row = stmtGetCooldown.get(canonical, action)
  const lastTime = row?.last_time || 0
  const elapsed = now - lastTime

  if (elapsed < cooldownMs) {
    const remainingMs = cooldownMs - elapsed
    return {
      onCooldown: true,
      remainingMs,
      remainingText: formatRemainingTime(remainingMs)
    }
  }
  return {
    onCooldown: false,
    remainingMs: 0,
    remainingText: '0d'
  }
}

export function setRpgCooldown(jid, action) {
  const canonical = resolveRpgJid(jid)
  stmtSetCooldown.run(canonical, action, Date.now())
}

// ── Jail Check ──
export function checkJailStatus(jid) {
  const player = getPlayer(jid)
  if (!player) return { jailed: false, remainingText: '' }
  const now = Date.now()
  if (player.jail_until && player.jail_until > now) {
    return {
      jailed: true,
      remainingMs: player.jail_until - now,
      remainingText: formatRemainingTime(player.jail_until - now)
    }
  }
  return { jailed: false, remainingMs: 0, remainingText: '' }
}

// ── Daily Quests Helpers ──
const stmtGetQuestRow = db.prepare('SELECT * FROM rpg_quests WHERE jid = ? AND date_key = ?')
const stmtUpsertQuestRow = db.prepare(`
  INSERT INTO rpg_quests (jid, date_key, quests_json, bonus_claimed)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(jid, date_key) DO UPDATE SET
    quests_json = excluded.quests_json,
    bonus_claimed = excluded.bonus_claimed
`)

export function getJakartaDateKey() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
}

function generateDailyQuests() {
  const pool = [...DAILY_QUEST_POOL]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, 3).map((q) => ({
    id: q.id,
    type: q.type,
    title: q.title,
    desc: q.desc,
    cmd: q.cmd,
    target: q.target,
    progress: 0,
    claimed: false,
    gold: q.gold,
    exp: q.exp
  }))
}

export function getDailyQuests(jid) {
  const canonical = resolveRpgJid(jid)
  if (!canonical || !getPlayer(canonical)) return null
  const dateKey = getJakartaDateKey()
  let row = stmtGetQuestRow.get(canonical, dateKey)
  if (!row) {
    const quests = generateDailyQuests()
    stmtUpsertQuestRow.run(canonical, dateKey, JSON.stringify(quests), 0)
    return { dateKey, quests, bonusClaimed: false }
  }
  return {
    dateKey,
    quests: JSON.parse(row.quests_json || '[]'),
    bonusClaimed: !!row.bonus_claimed
  }
}

export function advanceQuestProgress(jid, type, amount = 1) {
  const canonical = resolveRpgJid(jid)
  if (!canonical || !getPlayer(canonical)) return []
  const state = getDailyQuests(canonical)
  if (!state) return []

  let changed = false
  const newlyCompleted = []
  for (const q of state.quests) {
    if (q.type === type && q.progress < q.target) {
      q.progress = Math.min(q.target, q.progress + Math.max(1, Math.floor(amount)))
      changed = true
      if (q.progress >= q.target) {
        newlyCompleted.push(q)
      }
    }
  }

  if (changed) {
    stmtUpsertQuestRow.run(canonical, state.dateKey, JSON.stringify(state.quests), state.bonusClaimed ? 1 : 0)
  }
  return newlyCompleted
}

export function claimCompletedQuests(jid) {
  const canonical = resolveRpgJid(jid)
  const state = getDailyQuests(canonical)
  if (!state) return null

  let totalGold = 0
  let totalExp = 0
  const claimedQuests = []

  for (const q of state.quests) {
    if (q.progress >= q.target && !q.claimed) {
      q.claimed = true
      totalGold += q.gold
      totalExp += q.exp
      claimedQuests.push(q)
    }
  }

  const allCompleted = state.quests.every((q) => q.progress >= q.target)
  let grandBonusAwarded = false
  if (allCompleted && !state.bonusClaimed) {
    state.bonusClaimed = true
    grandBonusAwarded = true
    totalGold += DAILY_QUEST_GRAND_BONUS.gold
    totalExp += DAILY_QUEST_GRAND_BONUS.exp
    addItem(canonical, DAILY_QUEST_GRAND_BONUS.item, DAILY_QUEST_GRAND_BONUS.qty)
  }

  if (claimedQuests.length > 0 || grandBonusAwarded) {
    stmtUpsertQuestRow.run(canonical, state.dateKey, JSON.stringify(state.quests), state.bonusClaimed ? 1 : 0)
  }

  const lvRes = (totalGold > 0 || totalExp > 0) ? addGoldAndExp(canonical, totalGold, totalExp) : null
  return {
    claimedQuests,
    grandBonusAwarded,
    totalGold: lvRes?.goldGain ?? totalGold,
    totalExp: lvRes?.expGain ?? totalExp,
    lvRes
  }
}

// ── Garden / Farming Helpers ──
const stmtGetGarden = db.prepare('SELECT * FROM rpg_garden WHERE jid = ? ORDER BY plot_id ASC')
const stmtUpsertGarden = db.prepare(`
  INSERT INTO rpg_garden (jid, plot_id, seed_id, planted_at, ready_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(jid, plot_id) DO UPDATE SET
    seed_id = excluded.seed_id,
    planted_at = excluded.planted_at,
    ready_at = excluded.ready_at
`)
const stmtDeleteGardenPlot = db.prepare('DELETE FROM rpg_garden WHERE jid = ? AND plot_id = ?')

export function getGardenPlots(jid) {
  const canonical = resolveRpgJid(jid)
  return stmtGetGarden.all(canonical)
}

export function plantGardenPlot(jid, plotId, seedId, plantedAt, readyAt) {
  const canonical = resolveRpgJid(jid)
  stmtUpsertGarden.run(canonical, plotId, seedId, plantedAt, readyAt)
}

export function removeGardenPlot(jid, plotId) {
  const canonical = resolveRpgJid(jid)
  stmtDeleteGardenPlot.run(canonical, plotId)
}

// ── Leaderboard Query ──
export function getLeaderboard(type = 'wealth', limit = 10) {
  if (type === 'level') {
    return db.prepare(`
      SELECT jid, name, role, rebirth, level, exp, (gold + bank) AS wealth, wins, dungeon_clears
      FROM rpg_players
      ORDER BY rebirth DESC, level DESC, exp DESC
      LIMIT ?
    `).all(limit)
  }
  if (type === 'combat') {
    return db.prepare(`
      SELECT jid, name, role, rebirth, level, exp, (gold + bank) AS wealth, wins, dungeon_clears
      FROM rpg_players
      ORDER BY (wins + dungeon_clears) DESC, rebirth DESC, level DESC
      LIMIT ?
    `).all(limit)
  }
  return db.prepare(`
    SELECT jid, name, role, rebirth, level, exp, (gold + bank) AS wealth, wins, dungeon_clears
    FROM rpg_players
    ORDER BY (gold + bank) DESC, rebirth DESC, level DESC
    LIMIT ?
  `).all(limit)
}

export function parseDefeatedBosses(raw) {
  if (Array.isArray(raw)) return raw
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function markMapBossDefeated(jid, bossId) {
  const canonical = resolveRpgJid(jid)
  const player = getPlayer(canonical)
  if (!player || !bossId) return { firstClear: false, defeatedBosses: [] }
  const current = parseDefeatedBosses(player.defeated_bosses)
  if (current.includes(bossId)) {
    return { firstClear: false, defeatedBosses: current }
  }
  const updatedList = [...current, bossId]
  updatePlayer(canonical, { defeated_bosses: JSON.stringify(updatedList) })
  return { firstClear: true, defeatedBosses: updatedList }
}

export { db as rpgDb }

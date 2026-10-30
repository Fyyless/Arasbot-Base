// lib/loadPlugins.js

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import chalk from 'chalk'
import { pathToFileURL } from 'url'

let reloadPromise = null
let watchDebounce = null
const TMP_PATTERN = /\.tmp-[\w-]+\.mjs$/

function getReloadNonce() {
  return `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
}

async function importFresh(fullPath, nonce) {
  const fileUrl = `${pathToFileURL(fullPath).href}?v=${nonce}`
  return import(fileUrl)
}

async function collectPlugins(dir, baseDir = dir, allPlugins = [], nonce) {
  if (!fs.existsSync(dir)) return allPlugins
  const entries = await fs.promises.readdir(dir, { withFileTypes: true })
  const relativeDir = path.relative(baseDir, dir) || 'root'

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      await collectPlugins(fullPath, baseDir, allPlugins, nonce)
    } else if (entry.isFile() && entry.name.endsWith('.js') && !TMP_PATTERN.test(entry.name)) {
      try {
        const mod = await importFresh(fullPath, nonce)
        const plugin = mod?.default || mod

        if (plugin && typeof plugin.command === 'string' && typeof plugin.execute === 'function') {
          const rawAlias = plugin.alias || plugin.aliases
          const aliasList = Array.isArray(rawAlias)
            ? rawAlias
            : typeof rawAlias === 'string'
            ? [rawAlias]
            : []

          Object.defineProperty(plugin, 'source', {
            value: `./${path.join('plugins', relativeDir === 'root' ? '' : relativeDir, entry.name).replaceAll(path.sep, '/')}`,
            enumerable: false,
            configurable: true
          })

          allPlugins.push({
            file: entry.name,
            folder: relativeDir,
            fullPath: fullPath,
            plugin: plugin,
            command: plugin.command.toLowerCase().trim(),
            aliases: aliasList.map((a) => String(a).toLowerCase().trim()).filter(Boolean)
          })
        } else {
          allPlugins.push({
            file: entry.name,
            folder: relativeDir,
            plugin: null,
            skip: true
          })
        }
      } catch (err) {
        allPlugins.push({
          file: entry.name,
          folder: relativeDir,
          plugin: null,
          error: err.message
        })
      }
    }
  }

  return allPlugins
}

export async function loadPlugins(dir) {
  const tempPlugins = new Map()
  let loadedCount = 0

  const nonce = getReloadNonce()
  const allPlugins = await collectPlugins(dir, dir, [], nonce)
  const folderGroups = new Map()

  for (const p of allPlugins) {
    const folder = p.folder
    if (!folderGroups.has(folder)) folderGroups.set(folder, { loaded: 0, errors: [] })
    const group = folderGroups.get(folder)

    if (p.error) {
      group.errors.push({ file: p.file, reason: p.error })
    } else if (!p.skip && p.plugin) {
      if (!tempPlugins.has(p.command)) {
        tempPlugins.set(p.command, p.plugin)
        p.plugin.category = p.folder
      }
      p.aliases.forEach((al) => {
        if (!tempPlugins.has(al)) tempPlugins.set(al, p.plugin)
      })
      group.loaded++
      loadedCount++
    }
  }

  for (const [folder, group] of folderGroups) {
    if (group.errors.length === 0) {
      console.log(chalk.blue('[LOADER] ') + chalk.cyan(folder) + chalk.green(` -> ${group.loaded} plugin siap.`))
    } else {
      console.log(chalk.blue('[LOADER] ') + chalk.yellow(folder) + chalk.white(` (Loaded: ${group.loaded})`))
      for (const err of group.errors) {
        console.log(chalk.red(`  ❌ ERROR ${err.file}: ${err.reason}`))
      }
    }
  }

  return {
    temp: tempPlugins,
    loaded: loadedCount
  }
}

export async function reloadGlobalPlugins(dir) {
  if (reloadPromise) return reloadPromise

  reloadPromise = loadPlugins(dir)
    .then((result) => {
      global.plugins = result.temp
      return result
    })
    .finally(() => {
      reloadPromise = null
    })

  return reloadPromise
}

let isWatching = false

export function watchPlugins(dir) {
  if (isWatching || !fs.existsSync(dir)) return
  isWatching = true

  try {
    fs.watch(dir, { recursive: true }, (_eventType, filename) => {
      if (!filename || !filename.endsWith('.js') || TMP_PATTERN.test(filename)) return

      clearTimeout(watchDebounce)
      watchDebounce = setTimeout(async () => {
        console.log(chalk.yellow(`\n[HOT-RELOAD] Terdeteksi perubahan pada "${filename}", memuat ulang plugins...`))
        const res = await reloadGlobalPlugins(dir).catch((err) => {
          console.error(chalk.red('[HOT-RELOAD ERROR]:'), err?.message || err)
        })
        if (res) {
          console.log(chalk.green(`[HOT-RELOAD] Selesai! ${res.loaded} plugin aktif di memori.\n`))
        }
      }, 500)
    })
    console.log(chalk.cyan('[LOADER] Hot-reload aktif: Perubahan file plugin akan otomatis diperbarui.'))
  } catch (err) {
    isWatching = false
    console.error(chalk.yellow('[LOADER] Gagal mengaktifkan file watcher:'), err?.message || err)
  }
}

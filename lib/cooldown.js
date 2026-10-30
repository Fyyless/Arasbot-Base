// lib/cooldown.js

import { config } from '../settings.js'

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

const cooldowns = new LRU(500)

// Bersihkan cache yang sudah kedaluwarsa setiap 3 menit tanpa menahan proses exit
setInterval(() => {
  const now = Date.now()
  for (const [k, time] of cooldowns.entries()) {
    if (now - time > 60000) cooldowns.delete(k)
  }
}, 3 * 60 * 1000).unref()

export function checkCooldown(sender, plugin, isOwner = false) {
  // Owner bebas cooldown
  if (isOwner) return { onCooldown: false, remainingMs: 0 }

  const now = Date.now()
  const globalCooldown = config.cooldownMs ?? 3000
  const pluginCooldown = plugin?.cooldown ?? globalCooldown

  // 1. Cek Cooldown Global per-Orang (jeda wajib setelah mengetik perintah apa pun)
  const lastGlobalTime = cooldowns.get(sender) || 0
  const elapsedGlobal = now - lastGlobalTime

  if (elapsedGlobal < globalCooldown) {
    const remainingMs = globalCooldown - elapsedGlobal
    return { onCooldown: true, remainingMs }
  }

  // 2. Cek Cooldown Spesifik Plugin (jika plugin punya durasi lebih lama dari global)
  if (pluginCooldown > globalCooldown) {
    const pluginKey = `${sender}:${plugin.command}`
    const lastPluginTime = cooldowns.get(pluginKey) || 0
    const elapsedPlugin = now - lastPluginTime

    if (elapsedPlugin < pluginCooldown) {
      const remainingMs = pluginCooldown - elapsedPlugin
      return { onCooldown: true, remainingMs }
    }
    cooldowns.set(pluginKey, now)
  }

  cooldowns.set(sender, now)

  return { onCooldown: false, remainingMs: 0 }
}

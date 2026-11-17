// lib/rpg/card.js

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import sharp from 'sharp'
import { TOOL_TIERS, WORLD_MAPS, expRequiredForLevel, getMapLockDetails } from './catalog.js'

sharp.cache(false)

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BASE_WORLD_MAP_PATH = path.join(__dirname, 'assets', 'world_map_base.jpg')

const ROLE_LABELS = {
  warrior: 'WARRIOR // KNIGHT',
  assassin: 'ASSASSIN // ROGUE',
  mage: 'MAGE // SORCERER',
  archer: 'ARCHER // RANGER'
}

const TIER_MONO_STYLES = {
  1: { border: '#27272a', strokeW: '1.2', accent: '#71717a', bar: '#71717a' }, // Kayu
  2: { border: '#3f3f46', strokeW: '1.3', accent: '#a1a1aa', bar: '#d4d4d8' }, // Besi
  3: { border: '#71717a', strokeW: '1.5', accent: '#e4e4e7', bar: '#e4e4e7' }, // Emas
  4: { border: '#a1a1aa', strokeW: '1.6', accent: '#f4f4f5', bar: '#f4f4f5' }, // Berlian
  5: { border: '#ffffff', strokeW: '1.8', accent: '#ffffff', bar: '#ffffff' }  // Mythril
}

const CLASS_EMBLEMS = {
  warrior: `
    <!-- Shield & Sword -->
    <path d="M300 72 L334 86 L334 118 C334 142 318 158 300 166 C282 158 266 142 266 118 L266 86 Z"
      fill="none" stroke="#ffffff" stroke-width="5" stroke-linejoin="round"/>
    <path d="M300 84 L300 152 M278 114 L322 114" stroke="#d4d4d8" stroke-width="4.5" stroke-linecap="round"/>
  `,
  assassin: `
    <!-- Twin Crossed Daggers -->
    <g transform="translate(300, 120)">
      <g transform="rotate(-45)">
        <polygon points="0,-46 6,-26 6,16 -6,16 -6,-26" fill="#ffffff"/>
        <rect x="-13" y="16" width="26" height="5" rx="2.5" fill="#d4d4d8"/>
        <rect x="-3.5" y="21" width="7" height="14" rx="2" fill="#a1a1aa"/>
      </g>
      <g transform="rotate(45)">
        <polygon points="0,-46 6,-26 6,16 -6,16 -6,-26" fill="#e4e4e7"/>
        <rect x="-13" y="16" width="26" height="5" rx="2.5" fill="#a1a1aa"/>
        <rect x="-3.5" y="21" width="7" height="14" rx="2" fill="#71717a"/>
      </g>
    </g>
  `,
  mage: `
    <!-- Arcane Star & Orb -->
    <circle cx="300" cy="120" r="22" fill="none" stroke="#ffffff" stroke-width="4.5"/>
    <circle cx="300" cy="120" r="8" fill="#ffffff"/>
    <path d="M300 72 L307 103 L338 96 L315 117 L344 128 L313 131 L322 162 L300 137 L278 162 L287 131 L256 128 L285 117 L262 96 L293 103 Z"
      fill="none" stroke="#d4d4d8" stroke-width="2.5" stroke-linejoin="round"/>
  `,
  archer: `
    <!-- Bow & Arrow -->
    <path d="M276 78 Q326 120 276 162" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>
    <line x1="276" y1="80" x2="276" y2="160" stroke="#71717a" stroke-width="2"/>
    <line x1="264" y1="120" x2="338" y2="120" stroke="#e4e4e7" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M328 110 L342 120 L328 130" fill="none" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
  `
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function fitName(str, maxLen = 22) {
  const s = String(str || 'Adventurer').trim() || 'Adventurer'
  return s.length > maxLen ? `${s.slice(0, maxLen - 2)}..` : s
}

function formatNum(value) {
  return Number(value || 0).toLocaleString('id-ID')
}

async function renderSvgToPng(svg, width, height) {
  return sharp(Buffer.from(svg), { density: 144 })
    .resize(width, height, { kernel: 'lanczos3' })
    .png()
    .toBuffer()
}

export async function renderProfileCard(stats) {
  const { player, tools, totalAtk, totalDef, totalMaxHp, critRate, classInfo } = stats
  const rebirth = player.rebirth || 0
  const roleLabel = rebirth > 0
    ? `${(classInfo?.name || 'EVOLVED').toUpperCase()} // ${(classInfo?.title || 'AWAKENED').toUpperCase()} (R${rebirth})`
    : (ROLE_LABELS[player.role] || ROLE_LABELS.warrior)
  const badgeTopTitle = rebirth > 0 ? `REBIRTH x${rebirth}` : 'ADVENTURER'

  const displayName = fitName(player.name, 24)
  const nameFontSize = displayName.length > 18 ? 20 : 24

  const expMax = expRequiredForLevel(player.level)
  const hpPct = Math.max(0, Math.min(100, Math.round((player.hp / Math.max(1, totalMaxHp)) * 100)))
  const stamPct = Math.max(0, Math.min(100, Math.round((player.stamina / Math.max(1, player.max_stamina)) * 100)))
  const expPct = Math.max(0, Math.min(100, Math.round((player.exp / Math.max(1, expMax)) * 100)))

  const hpBarW = hpPct > 0 ? Math.max(14, Math.round((hpPct / 100) * 320)) : 0
  const stamBarW = stamPct > 0 ? Math.max(14, Math.round((stamPct / 100) * 320)) : 0
  const expBarW = expPct > 0 ? Math.max(14, Math.round((expPct / 100) * 320)) : 0

  const toolOrder = [
    { key: 'weapon', label: 'WEAPON' },
    { key: 'armor', label: 'ARMOR' },
    { key: 'pickaxe', label: 'PICKAXE' },
    { key: 'fishingrod', label: 'ROD' },
    { key: 'axe', label: 'AXE' }
  ]

  const toolBoxesSvg = toolOrder.map((item, idx) => {
    const t = tools[item.key] || { tier: 1, level: 0, durability: 60, max_dur: 60 }
    const tierData = TOOL_TIERS[t.tier] || TOOL_TIERS[1]
    const style = TIER_MONO_STYLES[t.tier] || TIER_MONO_STYLES[1]
    const durPct = Math.max(0, Math.min(100, Math.round((t.durability / Math.max(1, t.max_dur)) * 100)))
    const durW = durPct > 0 ? Math.max(6, Math.round((durPct / 100) * 116)) : 0
    const durFill = durPct > 25 ? style.bar : '#52525b'
    const x = 32 + idx * 150

    return `
      <g transform="translate(${x}, 362)">
        <rect width="136" height="74" rx="10" fill="#141416" stroke="${style.border}" stroke-width="${style.strokeW}"/>
        <text x="12" y="22" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="700" fill="#71717a">${item.label}</text>
        <text x="124" y="22" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="800" fill="${style.accent}">+${t.level}</text>
        <text x="12" y="42" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="800" fill="#ffffff">${escapeXml(tierData.name.toUpperCase())}</text>
        <rect x="10" y="54" width="116" height="6" rx="3" fill="#27272a"/>
        ${durW > 0 ? `<rect x="10" y="54" width="${durW}" height="6" rx="3" fill="${durFill}"/>` : ''}
      </g>
    `
  }).join('')

  const svg = `
  <svg width="800" height="460" viewBox="0 0 800 460" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bgMono" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#070709"/>
        <stop offset="50%" stop-color="#0d0d10"/>
        <stop offset="100%" stop-color="#141418"/>
      </linearGradient>
      <pattern id="gridMono" width="24" height="24" patternUnits="userSpaceOnUse">
        <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#ffffff" stroke-opacity="0.03" stroke-width="1"/>
      </pattern>
      <linearGradient id="barWhite" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#d4d4d8"/>
        <stop offset="100%" stop-color="#ffffff"/>
      </linearGradient>
      <linearGradient id="barSteel" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#71717a"/>
        <stop offset="100%" stop-color="#e4e4e7"/>
      </linearGradient>
      <linearGradient id="barMuted" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#52525b"/>
        <stop offset="100%" stop-color="#a1a1aa"/>
      </linearGradient>
    </defs>

    <!-- Matte Black Background + Grid -->
    <rect width="800" height="460" rx="20" fill="url(#bgMono)"/>
    <rect width="800" height="460" rx="20" fill="url(#gridMono)"/>
    <rect x="10" y="10" width="780" height="440" rx="16" fill="none" stroke="#ffffff" stroke-width="1" stroke-opacity="0.16"/>

    <!-- Minimalist Corner Tech Brackets -->
    <path d="M 22 44 L 22 22 L 44 22" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-opacity="0.5"/>
    <path d="M 756 22 L 778 22 L 778 44" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-opacity="0.5"/>

    <!-- Top Header Banner -->
    <rect x="32" y="28" width="736" height="76" rx="14" fill="#141416" stroke="#2c2c30" stroke-width="1"/>
    <rect x="32" y="28" width="6" height="76" rx="3" fill="#ffffff"/>

    <text x="58" y="58" font-family="Segoe UI, Arial, sans-serif" font-size="${nameFontSize}" font-weight="900" fill="#ffffff">${escapeXml(displayName)}</text>
    <text x="58" y="84" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="700" fill="#a1a1aa" letter-spacing="1.6">${escapeXml(roleLabel)}</text>

    <!-- High-Contrast Inverted Level Badge -->
    <rect x="630" y="42" width="118" height="48" rx="10" fill="#ffffff"/>
    <text x="689" y="61" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="10.5" font-weight="800" fill="#3f3f46" letter-spacing="0.8">${escapeXml(badgeTopTitle)}</text>
    <text x="689" y="81" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="900" fill="#09090b">LV. ${player.level}</text>

    <!-- Left Panel: Vitals -->
    <rect x="32" y="122" width="360" height="220" rx="14" fill="#141416" fill-opacity="0.85" stroke="#27272a" stroke-width="1"/>

    <text x="52" y="152" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="700" fill="#e4e4e7" letter-spacing="0.5">HEALTH (HP)</text>
    <text x="372" y="152" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="800" fill="#ffffff">${player.hp} / ${totalMaxHp}</text>
    <rect x="52" y="162" width="320" height="14" rx="7" fill="#27272a"/>
    ${hpBarW > 0 ? `<rect x="52" y="162" width="${hpBarW}" height="14" rx="7" fill="url(#barWhite)"/>` : ''}

    <text x="52" y="212" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="700" fill="#d4d4d8" letter-spacing="0.5">STAMINA (ENERGY)</text>
    <text x="372" y="212" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="800" fill="#ffffff">${player.stamina} / ${player.max_stamina}</text>
    <rect x="52" y="222" width="320" height="14" rx="7" fill="#27272a"/>
    ${stamBarW > 0 ? `<rect x="52" y="222" width="${stamBarW}" height="14" rx="7" fill="url(#barSteel)"/>` : ''}

    <text x="52" y="272" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="700" fill="#a1a1aa" letter-spacing="0.5">EXPERIENCE (EXP)</text>
    <text x="372" y="272" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="800" fill="#ffffff">${formatNum(player.exp)} / ${formatNum(expMax)} (${expPct}%)</text>
    <rect x="52" y="282" width="320" height="14" rx="7" fill="#27272a"/>
    ${expBarW > 0 ? `<rect x="52" y="282" width="${expBarW}" height="14" rx="7" fill="url(#barMuted)"/>` : ''}

    <line x1="52" y1="309" x2="372" y2="309" stroke="#27272a" stroke-width="1"/>
    <text x="52" y="328" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#a1a1aa" letter-spacing="0.6">SKILL: <tspan fill="#ffffff">${escapeXml(stats.classInfo.skill.name.toUpperCase())}</tspan></text>

    <!-- Right Top: Combat Stats -->
    <rect x="408" y="122" width="360" height="118" rx="14" fill="#141416" fill-opacity="0.85" stroke="#27272a" stroke-width="1"/>
    <text x="428" y="148" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="800" fill="#71717a" letter-spacing="1.2">COMBAT ATTRIBUTES</text>
    <text x="748" y="148" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="10.5" font-weight="800" fill="#e4e4e7" letter-spacing="0.8">MAP: ${escapeXml(stats.mapInfo?.shortLabel || 'DESA GUILD')}</text>

    <text x="428" y="180" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#a1a1aa">ATK: <tspan fill="#ffffff" font-weight="900">${totalAtk}</tspan> <tspan fill="#d4d4d8" font-size="12">(+${stats.bonusAtk})</tspan></text>
    <text x="600" y="180" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#a1a1aa">DEF: <tspan fill="#ffffff" font-weight="900">${totalDef}</tspan> <tspan fill="#d4d4d8" font-size="12">(+${stats.bonusDef})</tspan></text>
    <text x="428" y="214" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#a1a1aa">CRIT: <tspan fill="#ffffff" font-weight="900">${critRate}%</tspan></text>
    <text x="600" y="214" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#a1a1aa">VICTORIES: <tspan fill="#ffffff" font-weight="900">${player.wins + player.dungeon_clears}</tspan></text>

    <!-- Right Bottom: Treasury -->
    <rect x="408" y="252" width="360" height="90" rx="14" fill="#141416" fill-opacity="0.85" stroke="#27272a" stroke-width="1"/>
    <text x="428" y="278" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="800" fill="#71717a" letter-spacing="1.2">GUILD TREASURY &amp; BANK</text>
    <text x="428" y="305" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#a1a1aa">DOMPET: <tspan fill="#ffffff" font-weight="900">${formatNum(player.gold)} Gold</tspan></text>
    <text x="428" y="328" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="700" fill="#a1a1aa">BANK: <tspan fill="#e4e4e7" font-weight="800">${formatNum(player.bank)} / ${formatNum(stats.bankCap)} Gold</tspan></text>

    <!-- Bottom Row: Tools & Equipment -->
    ${toolBoxesSvg}
  </svg>`

  return renderSvgToPng(svg, 800, 460)
}

export async function renderBossCard(raid) {
  const hpPct = Math.max(0, Math.min(100, Math.round((raid.hp / Math.max(1, raid.maxHp)) * 100)))
  const hpBarW = hpPct > 0 ? Math.max(20, Math.round((hpPct / 100) * 696)) : 0
  const bossTitle = fitName(raid.name, 28).toUpperCase()
  const titleSize = bossTitle.length > 22 ? 25 : 30

  const svg = `
  <svg width="800" height="300" viewBox="0 0 800 300" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="raidMono" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#070709"/>
        <stop offset="50%" stop-color="#111114"/>
        <stop offset="100%" stop-color="#18181b"/>
      </linearGradient>
      <pattern id="hazardStripes" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="20" stroke="#ffffff" stroke-opacity="0.035" stroke-width="2"/>
      </pattern>
      <linearGradient id="bossWhite" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#e4e4e7"/>
        <stop offset="100%" stop-color="#ffffff"/>
      </linearGradient>
    </defs>

    <rect width="800" height="300" rx="20" fill="url(#raidMono)"/>
    <rect width="800" height="300" rx="20" fill="url(#hazardStripes)"/>
    <rect x="12" y="12" width="776" height="276" rx="16" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-opacity="0.24"/>

    <!-- Emergency Badge -->
    <rect x="52" y="34" width="290" height="28" rx="6" fill="#ffffff"/>
    <text x="197" y="53" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="900" fill="#09090b" letter-spacing="1.2">WORLD BOSS RAID // EMERGENCY</text>

    <text x="52" y="102" font-family="Segoe UI, Arial, sans-serif" font-size="${titleSize}" font-weight="900" fill="#ffffff">${escapeXml(bossTitle)}</text>

    <text x="52" y="144" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#d4d4d8">BOSS HP: <tspan fill="#ffffff" font-weight="900">${formatNum(raid.hp)} / ${formatNum(raid.maxHp)} (${hpPct}%)</tspan></text>
    <rect x="52" y="158" width="696" height="24" rx="12" fill="#27272a" stroke="#52525b" stroke-width="1"/>
    ${hpBarW > 0 ? `<rect x="52" y="158" width="${hpBarW}" height="24" rx="12" fill="url(#bossWhite)"/>` : ''}

    <rect x="52" y="208" width="696" height="54" rx="10" fill="#141416" stroke="#27272a" stroke-width="1"/>
    <text x="72" y="240" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="800" fill="#ffffff">REWARD POOL: <tspan fill="#d4d4d8">${formatNum(raid.goldPool)} GOLD + ${formatNum(raid.expPool)} EXP</tspan></text>
    <text x="728" y="240" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#a1a1aa">ATTACKERS: <tspan fill="#ffffff" font-weight="900">${raid.participants.size} PLAYER</tspan></text>
  </svg>`

  return renderSvgToPng(svg, 800, 300)
}

export async function renderGuildCard(stats, fallbackName = 'Adventurer') {
  const isRegistered = !!stats?.player
  const player = stats?.player
  const rebirth = player?.rebirth || 0
  const roleLabel = isRegistered
    ? (rebirth > 0
        ? `${(stats.classInfo?.name || 'EVOLVED').toUpperCase()} // REBIRTH x${rebirth}`
        : (ROLE_LABELS[player.role] || ROLE_LABELS.warrior))
    : 'UNREGISTERED // GUEST'
  const accentFill = isRegistered ? '#ffffff' : '#71717a'

  const titleName = fitName(isRegistered ? player.name : fallbackName, 22)
  const nameSize = titleName.length > 16 ? 24 : 28
  const badgeTop = isRegistered ? `LV. ${player.level}` : 'NEW'
  const badgeSub = isRegistered
    ? (rebirth > 0 ? `R${rebirth} ${(stats.classInfo?.name || 'CLASS').toUpperCase()}` : (stats.classInfo?.name || 'CLASS').toUpperCase())
    : 'GUEST'
  const badgeSubSize = badgeSub.length > 10 ? 9.5 : 11

  const hpText = isRegistered ? `${player.hp} / ${stats.totalMaxHp}` : '-'
  const stamText = isRegistered ? `${player.stamina} / ${player.max_stamina}` : '-'
  const goldText = isRegistered ? `${formatNum(player.gold)} Gold` : '0 Gold'
  const bankText = isRegistered ? `${formatNum(player.bank)} Gold` : '0 Gold'
  const ecoSize = Math.max(goldText.length, bankText.length) > 14 ? 13.5 : 15

  const hpPct = isRegistered ? Math.max(0, Math.min(100, Math.round((player.hp / Math.max(1, stats.totalMaxHp)) * 100))) : 0
  const stamPct = isRegistered ? Math.max(0, Math.min(100, Math.round((player.stamina / Math.max(1, player.max_stamina)) * 100))) : 0
  const hpW = hpPct > 0 ? Math.max(10, Math.round((hpPct / 100) * 146)) : 0
  const stamW = stamPct > 0 ? Math.max(10, Math.round((stamPct / 100) * 146)) : 0

  const svg = `
  <svg width="800" height="250" viewBox="0 0 800 250" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="guildMono" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#070709"/>
        <stop offset="50%" stop-color="#0e0e11"/>
        <stop offset="100%" stop-color="#16161a"/>
      </linearGradient>
      <pattern id="guildGrid" width="22" height="22" patternUnits="userSpaceOnUse">
        <path d="M 22 0 L 0 0 0 22" fill="none" stroke="#ffffff" stroke-opacity="0.03" stroke-width="1"/>
      </pattern>
    </defs>

    <rect width="800" height="250" rx="20" fill="url(#guildMono)"/>
    <rect width="800" height="250" rx="20" fill="url(#guildGrid)"/>
    <rect x="10" y="10" width="780" height="230" rx="16" fill="none" stroke="#ffffff" stroke-width="1" stroke-opacity="0.16"/>

    <!-- Left Accent Stripe -->
    <rect x="36" y="34" width="5" height="72" rx="2.5" fill="${accentFill}"/>

    <!-- Header -->
    <text x="54" y="46" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="800" fill="#a1a1aa" letter-spacing="1.8">ARASBOT ADVENTURER GUILD  //  HYBRID RPG</text>
    <text x="54" y="82" font-family="Segoe UI, Arial, sans-serif" font-size="${nameSize}" font-weight="900" fill="#ffffff">${escapeXml(titleName)}</text>
    <text x="54" y="104" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="700" fill="#71717a" letter-spacing="1">${escapeXml(roleLabel)}</text>

    <!-- Inverted Badge -->
    <rect x="634" y="36" width="130" height="58" rx="12" fill="#ffffff"/>
    <text x="699" y="58" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="${badgeSubSize}" font-weight="800" fill="#3f3f46">${escapeXml(badgeSub)}</text>
    <text x="699" y="81" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="900" fill="#09090b">${escapeXml(badgeTop)}</text>

    <!-- 4 Symmetric Stat Cards -->
    <g transform="translate(36, 130)">
      <rect width="174" height="86" rx="12" fill="#141416" stroke="#27272a" stroke-width="1"/>
      <text x="14" y="24" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="700" fill="#71717a">HEALTH (HP)</text>
      <text x="14" y="49" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="800" fill="#ffffff">${escapeXml(hpText)}</text>
      <rect x="14" y="62" width="146" height="7" rx="3.5" fill="#27272a"/>
      ${hpW > 0 ? `<rect x="14" y="62" width="${hpW}" height="7" rx="3.5" fill="#ffffff"/>` : ''}
    </g>

    <g transform="translate(221, 130)">
      <rect width="174" height="86" rx="12" fill="#141416" stroke="#27272a" stroke-width="1"/>
      <text x="14" y="24" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="700" fill="#71717a">STAMINA</text>
      <text x="14" y="49" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="800" fill="#ffffff">${escapeXml(stamText)}</text>
      <rect x="14" y="62" width="146" height="7" rx="3.5" fill="#27272a"/>
      ${stamW > 0 ? `<rect x="14" y="62" width="${stamW}" height="7" rx="3.5" fill="#d4d4d8"/>` : ''}
    </g>

    <g transform="translate(406, 130)">
      <rect width="174" height="86" rx="12" fill="#141416" stroke="#27272a" stroke-width="1"/>
      <text x="14" y="24" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="700" fill="#71717a">DOMPET</text>
      <text x="14" y="54" font-family="Segoe UI, Arial, sans-serif" font-size="${ecoSize}" font-weight="800" fill="#ffffff">${escapeXml(goldText)}</text>
      <text x="14" y="74" font-family="Segoe UI, Arial, sans-serif" font-size="10.5" font-weight="600" fill="#52525b">Tunai di Tangan</text>
    </g>

    <g transform="translate(591, 130)">
      <rect width="174" height="86" rx="12" fill="#141416" stroke="#27272a" stroke-width="1"/>
      <text x="14" y="24" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="700" fill="#71717a">BANK ATM</text>
      <text x="14" y="54" font-family="Segoe UI, Arial, sans-serif" font-size="${ecoSize}" font-weight="800" fill="#ffffff">${escapeXml(bankText)}</text>
      <text x="14" y="74" font-family="Segoe UI, Arial, sans-serif" font-size="10.5" font-weight="600" fill="#52525b">Brankas Aman</text>
    </g>
  </svg>`

  return renderSvgToPng(svg, 800, 250)
}

export async function renderClassBanner(cls) {
  const roleId = cls?.id || 'warrior'
  const emblem = CLASS_EMBLEMS[roleId] || CLASS_EMBLEMS.warrior
  const nameText = String(cls?.name || roleId).toUpperCase()
  const subText = `${String(cls?.title || 'ADVENTURER').toUpperCase()} • ${String(cls?.skill?.name || 'SKILL').toUpperCase()}`

  const svg = `
  <svg width="600" height="400" viewBox="0 0 600 400" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="classMono" cx="50%" cy="40%" r="70%">
        <stop offset="0%" stop-color="#1c1c20"/>
        <stop offset="100%" stop-color="#070709"/>
      </radialGradient>
      <pattern id="classGrid" width="24" height="24" patternUnits="userSpaceOnUse">
        <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#ffffff" stroke-opacity="0.03" stroke-width="1"/>
      </pattern>
    </defs>

    <rect width="600" height="400" fill="url(#classMono)"/>
    <rect width="600" height="400" fill="url(#classGrid)"/>
    <rect x="16" y="16" width="568" height="368" rx="16" fill="none" stroke="#ffffff" stroke-opacity="0.2" stroke-width="1.2"/>

    <!-- Minimalist Emblem Circle -->
    <circle cx="300" cy="148" r="68" fill="#141416" stroke="#ffffff" stroke-width="2" stroke-opacity="0.85"/>
    <circle cx="300" cy="148" r="56" fill="none" stroke="#ffffff" stroke-width="1" stroke-opacity="0.25" stroke-dasharray="4 4"/>
    <g transform="translate(0, 28)">
      ${emblem}
    </g>

    <!-- Role Tag -->
    <rect x="200" y="240" width="200" height="28" rx="8" fill="#ffffff"/>
    <text x="300" y="259" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="12" font-weight="900" fill="#09090b" letter-spacing="1.5">ADVENTURER CLASS</text>

    <!-- Title -->
    <text x="300" y="314" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="38" font-weight="900" fill="#ffffff" letter-spacing="3">${escapeXml(nameText)}</text>
    <text x="300" y="346" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="700" fill="#a1a1aa" letter-spacing="1.6">${escapeXml(subText)}</text>
  </svg>`

  return renderSvgToPng(svg, 600, 400)
}

export async function renderWorldMapCard(stats) {
  if (!fs.existsSync(BASE_WORLD_MAP_PATH)) return null

  const W = 1024
  const H = 576
  const player = stats?.player || {}
  const level = player.level || 1
  const rebirth = player.rebirth || 0
  const currentMapId = stats?.mapInfo?.id || player.current_map || 'desa_awal'
  const displayName = fitName(player.name || 'Adventurer', 18).toUpperCase()

  const regionLayout = [
    { id: 'desa_awal', title: 'DESA GUILD', sub: 'Kerja • Kebun • Dungeon', req: 'LV.1 • GRATIS', pinX: 215, pinY: 255, cardDx: -25, cardDy: 64 },
    { id: 'hutan_kabut', title: 'HUTAN KABUT', sub: 'Nebang • Berburu • Sungai', req: 'LV.1 • 50G', pinX: 495, pinY: 202, cardDx: 0, cardDy: 56 },
    { id: 'gua_kristal', title: 'GUA KRISTAL', sub: 'Nambang • Dungeon (+15%)', req: 'LV.1 • 100G', pinX: 775, pinY: 188, cardDx: 15, cardDy: 64 },
    { id: 'samudra_badai', title: 'SAMUDRA BADAI', sub: 'Mancing Laut • Raid', req: 'LV.5 • 450G', pinX: 540, pinY: 410, cardDx: 30, cardDy: 52 },
    { id: 'puncak_naga', title: 'PUNCAK NAGA', sub: 'Mythril • Naga • Raid', req: '1.500 GOLD', lockReq: 'LOCK LV.10', pinX: 908, pinY: 365, cardDx: -102, cardDy: 62 }
  ]

  const regions = regionLayout.map((cfg) => {
    const mapMeta = WORLD_MAPS[cfg.id]
    const lockInfo = getMapLockDetails(player, mapMeta)
    let lockLabel = cfg.lockReq || `LOCK ${cfg.req.split('•')[0].trim()}`
    if (!lockInfo.unlocked && lockInfo.levelOk && !lockInfo.bossOk) {
      lockLabel = 'LOCK BOSS'
    }
    return {
      ...cfg,
      unlocked: lockInfo.unlocked,
      lockLabel
    }
  })

  const activeRegion = regions.find((r) => r.id === currentMapId) || regions[0]

  const markersSvg = regions.map((r) => {
    const isHere = r.id === currentMapId
    const bw = 224
    const bh = 54
    const bx = Math.max(120, Math.min(W - 120, r.pinX + r.cardDx))
    const by = Math.max(84, Math.min(H - 74, r.pinY + r.cardDy))
    const left = bx - bw / 2
    const top = by - bh / 2

    const cardFill = isHere ? '#fbf4e4' : r.unlocked ? '#1e1610' : '#181310'
    const cardOpacity = isHere ? '0.96' : r.unlocked ? '0.92' : '0.88'
    const strokeCol = isHere ? '#8b1e1e' : r.unlocked ? '#d4b483' : '#7c6b55'
    const strokeDash = isHere || r.unlocked ? '' : 'stroke-dasharray="4 3"'
    const strokeW = isHere ? '2.4' : '1.4'

    const titleCol = isHere ? '#23120b' : r.unlocked ? '#fdf5e6' : '#d2c2aa'
    const subCol = isHere ? '#5c3c24' : r.unlocked ? '#d6c19e' : '#9c8b74'
    const tagFill = isHere ? '#8b1e1e' : r.unlocked ? '#38291d' : '#2a211b'
    const tagCol = isHere ? '#fff8ec' : r.unlocked ? '#f3dec0' : '#c0ad91'
    const badgeText = isHere ? 'DI SINI' : r.unlocked ? r.req : r.lockLabel
    const badgeW = Math.max(58, badgeText.length * 6.0 + 14)

    const pinOuter = isHere ? '#8b1e1e' : r.unlocked ? '#231810' : '#4a3d31'
    const pinInner = isHere ? '#fff7e8' : r.unlocked ? '#f0d8ab' : '#9c8b74'

    return `
      <line x1="${r.pinX}" y1="${r.pinY}" x2="${bx}" y2="${top + bh / 2}" stroke="${isHere ? '#8b1e1e' : '#2b1e14'}" stroke-width="1.6" stroke-dasharray="3 2" opacity="0.8"/>

      ${isHere ? `
        <circle cx="${r.pinX}" cy="${r.pinY}" r="18" fill="#8b1e1e" fill-opacity="0.22" stroke="#8b1e1e" stroke-width="1.5"/>
        <path d="M${r.pinX} ${r.pinY - 18} C${r.pinX - 9} ${r.pinY - 18} ${r.pinX - 13} ${r.pinY - 10} ${r.pinX - 13} ${r.pinY - 5} C${r.pinX - 13} ${r.pinY + 3} ${r.pinX} ${r.pinY + 13} ${r.pinX} ${r.pinY + 13} C${r.pinX} ${r.pinY + 13} ${r.pinX + 13} ${r.pinY + 3} ${r.pinX + 13} ${r.pinY - 5} C${r.pinX + 13} ${r.pinY - 10} ${r.pinX + 9} ${r.pinY - 18} ${r.pinX} ${r.pinY - 18} Z" fill="${pinOuter}" stroke="#fff7e8" stroke-width="2"/>
        <circle cx="${r.pinX}" cy="${r.pinY - 6}" r="4.2" fill="${pinInner}"/>
      ` : r.unlocked ? `
        <circle cx="${r.pinX}" cy="${r.pinY}" r="9" fill="${pinOuter}" stroke="#f3dec0" stroke-width="1.8"/>
        <circle cx="${r.pinX}" cy="${r.pinY}" r="3.5" fill="${pinInner}"/>
      ` : `
        <circle cx="${r.pinX}" cy="${r.pinY}" r="10" fill="${pinOuter}" fill-opacity="0.92" stroke="#8c7a62" stroke-width="1.4"/>
        <rect x="${r.pinX - 4}" y="${r.pinY - 1}" width="8" height="6" rx="1" fill="none" stroke="#c8b59b" stroke-width="1.2"/>
        <path d="M${r.pinX - 2.5} ${r.pinY - 1} V${r.pinY - 3.5} A2.5 2.5 0 0 1 ${r.pinX + 2.5} ${r.pinY - 3.5} V${r.pinY - 1}" fill="none" stroke="#c8b59b" stroke-width="1.2"/>
      `}

      <g transform="translate(${left}, ${top})">
        <rect width="${bw}" height="${bh}" rx="9" fill="${cardFill}" fill-opacity="${cardOpacity}" stroke="${strokeCol}" stroke-width="${strokeW}" ${strokeDash}/>
        <text x="11" y="21.5" font-family="Georgia, 'Times New Roman', serif" font-size="11.8" font-weight="bold" fill="${titleCol}" letter-spacing="0.3">${escapeXml(r.title)}</text>
        <rect x="${bw - badgeW - 8}" y="8" width="${badgeW}" height="16" rx="4" fill="${tagFill}"/>
        <text x="${bw - badgeW / 2 - 8}" y="19" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="8.2" font-weight="800" fill="${tagCol}" letter-spacing="0.4">${escapeXml(badgeText)}</text>
        <text x="11" y="41" font-family="Segoe UI, Arial, sans-serif" font-size="9.8" font-weight="600" fill="${subCol}">${escapeXml(r.sub)}</text>
      </g>
    `
  }).join('')

  const overlaySvg = `
  <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <rect x="20" y="14" width="${W - 40}" height="44" rx="10" fill="#1b140d" fill-opacity="0.90" stroke="#c8a96e" stroke-width="1.4"/>
    <text x="38" y="42.5" font-family="Georgia, 'Times New Roman', serif" font-size="18.5" font-weight="bold" fill="#fff7e8" letter-spacing="1.0">ATLAS PETUALANGAN DUNIA</text>

    <rect x="${W - 296}" y="20" width="264" height="32" rx="7" fill="#fbf4e4" stroke="#8b1e1e" stroke-width="1.2"/>
    <text x="${W - 164}" y="33" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="9" font-weight="800" fill="#5c3c24" letter-spacing="0.6">${escapeXml(displayName)} • LV.${level}${rebirth > 0 ? ` • R${rebirth}` : ''}</text>
    <text x="${W - 164}" y="46.5" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="11.5" font-weight="bold" fill="#8b1e1e">LOKASI: ${escapeXml(activeRegion.title)}</text>

    ${markersSvg}

    <rect x="20" y="${H - 42}" width="${W - 40}" height="28" rx="8" fill="#1b140d" fill-opacity="0.88" stroke="#c8a96e" stroke-width="1.1"/>
    <circle cx="38" cy="${H - 28}" r="5" fill="#8b1e1e" stroke="#fff7e8" stroke-width="1.3"/>
    <text x="48" y="${H - 24.5}" font-family="Segoe UI, Arial, sans-serif" font-size="9.5" font-weight="800" fill="#fff7e8">POSISI KAMU</text>

    <circle cx="136" cy="${H - 28}" r="4.5" fill="#231810" stroke="#f3dec0" stroke-width="1.3"/>
    <text x="146" y="${H - 24.5}" font-family="Segoe UI, Arial, sans-serif" font-size="9.5" font-weight="700" fill="#f3dec0">TERBUKA</text>

    <circle cx="218" cy="${H - 28}" r="4.5" fill="#4a3d31" stroke="#8c7a62" stroke-width="1.2"/>
    <text x="228" y="${H - 24.5}" font-family="Segoe UI, Arial, sans-serif" font-size="9.5" font-weight="700" fill="#baa88f">TERKUNCI LEVEL</text>

    <text x="${W - 34}" y="${H - 24.5}" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="9.5" font-weight="700" fill="#e6cfab">Pindah Instan: .map pindah &lt;wilayah&gt;  •  Ekspedisi: .ekspedisi</text>
  </svg>`

  return sharp(BASE_WORLD_MAP_PATH)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .jpeg({ quality: 90 })
    .toBuffer()
}

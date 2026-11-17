// plugins/rpg/dungeon.js

import { Button } from '../../lib/messageBuilder.js'
import {
  DUNGEONS,
  ITEMS,
  formatGold
} from '../../lib/rpg/catalog.js'
import {
  getPlayerStats,
  updatePlayer,
  addGoldAndExp,
  addItem,
  addItemsBatch,
  getItemCount,
  useToolDurability,
  checkRpgCooldown,
  setRpgCooldown,
  advanceQuestProgress
} from '../../db/rpg.js'
import {
  applyCommandFooter,
  activeDungeons,
  activeMapBosses,
  activeRaids,
  ensureMapAction,
  ensurePlayer,
  randomInt,
  calculatePlayerHit,
  calculateMonsterHit,
  rollDungeonRewards,
  spawnGroupRaid,
  formatDropList,
  formatSection,
  formatLevelUpBanner,
  formatQuestNotice,
  sendActionNotice,
  sendPrivateButton
} from '../../lib/rpg/combat.js'
import { renderBossCard } from '../../lib/rpg/card.js'
import { handleMapBossTurn } from './world_events.js'

function buildDungeonHud(client, session, stats) {
  const { player, classInfo, totalMaxHp } = stats
  const m = session.monster

  const body =
    `⏱️ *Giliran Ke-${session.turn}*\n\n` +
    formatSection(`${m.emoji} *Monster: ${m.name}*`, [
      `❤️ *HP:* ${m.hp}/${m.maxHp}`,
      `⚔️ *ATK:* ${m.atk}  •  🛡️ *DEF:* ${m.def}`
    ]) +
    `\n\n` +
    formatSection(`${classInfo.emoji} *Status: ${player.name}* (Lv.${player.level})`, [
      `❤️ *HP:* ${player.hp}/${totalMaxHp}`,
      `⚡ *Stamina:* ${player.stamina}/${player.max_stamina}${session.shieldActive ? '  •  🛡️ Perisai Aktif' : ''}`
    ]) +
    `\n\n` +
    formatSection('📜 *Log Pertarungan*', session.logs)

  const btn = new Button(client)
    .setTitle(`🏰 Lantai ${session.floor} — ${session.dungeonName}`)
    .setBody(body)
    .addReply('⚔️ Serang Biasa', '.serang', { icon: 'REVIEW' })
    .addReply(`${classInfo.skill.emoji} ${classInfo.skill.name}`, '.skill', { icon: 'REVIEW' })
    .addReply('🧪 Minum Potion', '.dungeon heal', { icon: 'REVIEW' })
    .addReply('🏃 Kabur', '.kabur', { icon: 'REVIEW' })

  return applyCommandFooter(btn)
}

export default {
  command: 'dungeon',
  alias: ['dg', 'raid', 'boss', 'serang', 'attack', 'skill', 'kabur'],
  category: 'rpg',
  description: 'Pertarungan Turn-Based Dungeon (5 Lantai) & World Boss Raid Grup',

  async execute(m, { client, args }) {
    let cmd = m.command
    let sub = (args[0] || '').toLowerCase()
    const stats = await ensurePlayer(m, client, { checkJail: true })
    if (!stats) return

    // Smart routing untuk shortcut .serang / .attack / .skill / .kabur
    if (['serang', 'attack', 'skill', 'kabur'].includes(cmd)) {
      if (cmd === 'kabur') {
        if (!activeDungeons.has(m.sender) && activeMapBosses.has(stats.player.jid)) {
          return handleMapBossTurn(m, client, stats, 'run')
        }
        cmd = 'dungeon'
        sub = 'run'
      } else if (activeDungeons.has(m.sender)) {
        sub = cmd === 'skill' ? 'skill' : 'attack'
        cmd = 'dungeon'
      } else if (activeMapBosses.has(stats.player.jid)) {
        return handleMapBossTurn(m, client, stats, cmd === 'skill' ? 'skill' : 'attack')
      } else if (m.isGroup && activeRaids.has(m.chat)) {
        sub = cmd === 'skill' ? 'skill' : 'attack'
        cmd = 'raid'
      } else {
        const btn = new Button(client)
          .setTitle('⚔️ Tidak Ada Pertarungan')
          .setBody(`Kamu lagi nggak berada di dalam Dungeon maupun Boss Raid! Masuk dulu sebelum mukul angin, baka! 😤`)
          .addReply('🏰 Masuk Dungeon', '.dungeon', { icon: 'REVIEW' })
          .addReply('🐲 World Boss Raid', '.raid', { icon: 'REVIEW' })
        applyCommandFooter(btn)
        return btn.send(m.chat, { quoted: m.raw })
      }
    }

    const { player, classInfo, tools, totalMaxHp } = stats

    // A. WORLD BOSS RAID GRUP (.raid / .boss)
    if (['raid', 'boss'].includes(cmd)) {
      if (!m.isGroup) {
        return m.reply('Dasar nggak jelas! *World Boss Raid* cuma bisa dimainkan rame-rame di dalam Grup! 😤')
      }

      let raid = activeRaids.get(m.chat)

      // 1. Spawn Raid Baru jika belum ada
      if (!raid || sub === 'spawn') {
        if (!raid || raid.hp <= 0) {
          if (!await ensureMapAction(m, client, stats, 'raid')) return
          const cd = checkRpgCooldown(m.chat, 'group_raid_spawn', 5 * 60 * 1000)
          if (cd.onCooldown && !m.isOwner) {
            return sendActionNotice(m, client, {
              title: '⏳ Raid Cooldown',
              text: `World Boss baru aja dikalahkan! Tunggu *${cd.remainingText}* lagi sebelum memanggil Boss berikutnya!`,
              cmd: '.raid',
              buttons: [
                { label: '🐲 Cek Raid', id: '.raid' },
                { label: '🏰 Masuk Dungeon', id: '.dungeon' }
              ]
            })
          }
          setRpgCooldown(m.chat, 'group_raid_spawn')
          raid = spawnGroupRaid(m.chat)
        }

        const banner = await renderBossCard(raid).catch(() => null)
        const body =
          `🚨 *DARURAT!* Boss raksasa muncul di area Guild! Ayo keroyok bareng-bareng biar dapet hadiah besar! 😤🔥\n\n` +
          formatSection(`${raid.emoji} *${raid.name}*`, [
            `❤️ *HP Boss:* ${raid.hp.toLocaleString('id-ID')} / ${raid.maxHp.toLocaleString('id-ID')}`,
            `⚔️ *ATK:* ${raid.atk}  •  🛡️ *DEF:* ${raid.def}`
          ]) +
          `\n\n` +
          formatSection('🎁 *Total Hadiah Raid*', [
            `🪙 *Pool Gold:* ${formatGold(raid.goldPool)}`,
            `✨ *Pool EXP:* ${raid.expPool.toLocaleString('id-ID')} EXP`,
            `📦 *Bonus Top 3:* ${ITEMS[raid.crateReward].emoji} ${ITEMS[raid.crateReward].name}`
          ])

        const btn = new Button(client)
          .setTitle('🐲 World Boss Raid')
          .setBody(body)
          .addReply('⚔️ Serang Boss', '.serang', { icon: 'REVIEW' })
          .addReply(`${classInfo.skill.emoji} Gunakan Skill`, '.skill', { icon: 'REVIEW' })
          .addReply('🧪 Heal Darah', '.heal', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        if (banner) btn.setImage(banner)
        return btn.send(m.chat, { quoted: m.raw })
      }

      // 2. Serang Raid Boss (.raid attack / .raid skill / .serang / .skill)
      if (['attack', 'hit', 'skill'].includes(sub)) {
        const useSkill = sub === 'skill'
        const retryCmd = useSkill ? '.skill' : '.serang'

        const hitCd = checkRpgCooldown(m.sender, 'raid_hit', 6 * 1000)
        if (hitCd.onCooldown) {
          return sendActionNotice(m, client, {
            title: '⏳ Jeda Serangan Boss',
            text: `Tarik napas dulu *${hitCd.remainingText}* sebelum menyerang Boss lagi!`,
            cmd: retryCmd,
            buttons: [
              { label: '⚔️ Serang Lagi', id: '.serang' },
              { label: `${classInfo.skill.emoji} Gunakan Skill`, id: '.skill' },
              { label: '🧪 Heal Darah', id: '.heal' }
            ]
          })
        }

        if (player.hp <= 15) {
          return sendActionNotice(m, client, {
            title: '❤️ Darah Kritis',
            text: `Darahmu kritis (*${player.hp} HP*)! Pulihkan dulu pakai Potion sebelum maju lawan Boss, baka!`,
            cmd: '.heal',
            buttons: [
              { label: '🧪 Minum Potion', id: '.heal potion 1' },
              { label: '🍷 Mega Potion', id: '.heal mega_potion 1' },
              { label: '🏥 Menu Heal', id: '.heal' }
            ]
          })
        }

        if (useSkill && player.stamina < classInfo.skill.staminaCost) {
          return sendActionNotice(m, client, {
            title: '⚡ Stamina Tidak Cukup',
            text: `Stamina kamu kurang buat pakai *${classInfo.skill.name}* (Butuh *${classInfo.skill.staminaCost}⚡*, sisa *${player.stamina}⚡*)!`,
            cmd: '.serang',
            buttons: [
              { label: '⚔️ Serang Biasa', id: '.serang' },
              { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
              { label: '🧪 Menu Heal', id: '.heal' }
            ]
          })
        }

        setRpgCooldown(m.sender, 'raid_hit')
        const hit = calculatePlayerHit(stats, { useSkill, enemyDef: raid.def })
        raid.hp = Math.max(0, raid.hp - hit.totalDmg)

        const prev = raid.participants.get(m.sender) || { jid: m.sender, name: player.name, damage: 0, hits: 0 }
        prev.damage += hit.totalDmg
        prev.hits += 1
        raid.participants.set(m.sender, prev)

        useToolDurability(m.sender, 'weapon', 1)
        const raidQuests = advanceQuestProgress(m.sender, 'raid', 1)

        if (raid.hp > 0) {
          const bossCounter = calculateMonsterHit(raid, stats, hit.shieldTriggered)
          const newHp = Math.max(1, Math.min(totalMaxHp, player.hp + hit.healAmount - bossCounter))
          const newStam = useSkill ? Math.max(0, player.stamina - classInfo.skill.staminaCost) : player.stamina

          updatePlayer(m.sender, { hp: newHp, stamina: newStam })

          const topRows = [...raid.participants.values()]
            .sort((a, b) => b.damage - a.damage)
            .slice(0, 3)
            .map((p, i) => `${i + 1}. *${p.name}* — ${p.damage.toLocaleString('id-ID')} DMG`)

          const btn = new Button(client)
            .setTitle(`${raid.emoji} ${raid.name}`)
            .setBody(
              formatSection(`💥 *Serangan ${player.name}*`, [
                `*Aksi:* ${hit.skillName}${hit.isCrit ? ' *(Critical!)*' : ''}`,
                `*Damage Masuk:* -${hit.totalDmg} HP${hit.petDmg > 0 ? ` _(Naga +${hit.petDmg})_` : ''}`,
                `*Balasan Boss:* -${bossCounter} HP (HP-mu: ${newHp}/${totalMaxHp})`,
                `❤️ *Sisa HP Boss:* ${raid.hp.toLocaleString('id-ID')} / ${raid.maxHp.toLocaleString('id-ID')}`
              ]) +
              `\n\n` +
              formatSection('🏆 *Top Kontributor*', topRows) +
              formatQuestNotice(raidQuests)
            )
            .addReply('⚔️ Serang Lagi', '.serang', { icon: 'REVIEW' })
            .addReply(`${classInfo.skill.emoji} Gunakan Skill`, '.skill', { icon: 'REVIEW' })
            .addReply('🧪 Heal Darah', '.heal', { icon: 'REVIEW' })
          applyCommandFooter(btn)

          return btn.send(m.chat, { quoted: m.raw })
        }

        // BOSS MATI -> Bagikan Hadiah
        activeRaids.delete(m.chat)
        const sorted = [...raid.participants.values()].sort((a, b) => b.damage - a.damage)
        const totalTeamDmg = Math.max(1, sorted.reduce((acc, p) => acc + p.damage, 0))
        const crateMeta = ITEMS[raid.crateReward]

        const rewardRows = []
        const mentions = []

        for (let i = 0; i < sorted.length; i++) {
          const part = sorted[i]
          mentions.push(part.jid)
          const share = part.damage / totalTeamDmg
          const goldEarned = Math.max(500, Math.round(raid.goldPool * share))
          const expEarned = Math.max(120, Math.round(raid.expPool * share))

          addGoldAndExp(part.jid, goldEarned, expEarned)

          let bonusCrateText = ''
          if (i < 3) {
            const crateCount = i === 0 ? 2 : 1
            addItem(part.jid, raid.crateReward, crateCount)
            bonusCrateText = ` + ${crateCount}x ${crateMeta.name}`
          }

          const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '🎖️'
          rewardRows.push(
            `${medal} @${part.jid.split('@')[0]} (${part.damage.toLocaleString('id-ID')} DMG) ➔ +${formatGold(goldEarned)}, +${expEarned} EXP${bonusCrateText}`
          )
        }

        const btn = new Button(client)
          .setTitle('🏆 World Boss Dikalahkan')
          .setBody(
            `Serangan terakhir dari *${player.name}* merobohkan *${raid.emoji} ${raid.name}*! Lumayan kompak juga kalian! 😤✨\n\n` +
            formatSection('🎁 *Pembagian Hadiah Raid*', rewardRows)
          )
          .addReply('📦 Buka Crate', '.open', { icon: 'REVIEW' })
          .addReply('🏦 Simpan Gold', '.nabung all', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        btn.setContextInfo({ mentionedJid: mentions })
        return btn.send(m.chat, {
          quoted: m.raw,
          mentions,
          contextInfo: { mentionedJid: mentions }
        })
      }
    }

    // B. INTERACTIVE TURN-BASED DUNGEON (.dungeon / .dg)
    let session = activeDungeons.get(m.sender)

    // 1. Kabur dari Dungeon (.dungeon run / .kabur)
    if (sub === 'run' || sub === 'kabur') {
      if (!session) return m.reply('Kamu lagi nggak di dalam Dungeon tahu! 😤')
      activeDungeons.delete(m.sender)
      return m.reply(`🏃 Kamu memilih mundur dari *${session.dungeonName}*! Siapin peralatanmu dulu sebelum balik lagi!`)
    }

    // 2. Minum Potion saat di dalam Dungeon (.dungeon heal)
    if (sub === 'heal') {
      if (!session) {
        return m.reply('Pakai perintah *.heal* biasa kalau lagi di luar Dungeon!')
      }
      const pOwned = getItemCount(m.sender, 'potion')
      const mpOwned = getItemCount(m.sender, 'mega_potion')

      if (pOwned <= 0 && mpOwned <= 0) {
        return sendActionNotice(m, client, {
          title: '🧪 Potion Habis',
          text: `Stok *HP Potion* di tasmu habis! Pilih Serang atau Kabur sekarang!`,
          cmd: '.serang',
          buttons: [
            { label: '⚔️ Serang Biasa', id: '.serang' },
            { label: '🏃 Kabur', id: '.kabur' }
          ],
          privateTargets: [player.jid, m.sender]
        })
      }

      const useMega = pOwned <= 0 && mpOwned > 0
      const itemKey = useMega ? 'mega_potion' : 'potion'
      const baseHeal = useMega ? 280 : 90
      const mageMult = player.role === 'mage' ? 1.35 : 1.0
      const healed = Math.round(baseHeal * mageMult)

      addItem(m.sender, itemKey, -1)

      const grazeDmg = Math.max(2, Math.round(calculateMonsterHit(session.monster, stats, true) * 0.6))
      const newHp = Math.max(1, Math.min(totalMaxHp, player.hp + healed - grazeDmg))
      updatePlayer(m.sender, { hp: newHp })

      session.turn += 1
      session.shieldActive = false
      session.logs = [
        `🧪 Minum *${ITEMS[itemKey].name}* (+${healed} HP)`,
        `🐾 *${session.monster.name}* menyerang *-${grazeDmg} HP*`
      ]

      const refreshed = getPlayerStats(m.sender)
      const hud = buildDungeonHud(client, session, refreshed)
      return sendPrivateButton(hud, m, client, [player.jid, m.sender])
    }

    // 3. Aksi Serang / Skill di dalam Dungeon (.dungeon attack / .dungeon skill / .serang / .skill)
    if (['attack', 'skill', 'serang'].includes(sub)) {
      if (!session) {
        return m.reply('Kamu belum masuk ke dalam Dungeon! Ketik *.dungeon* buat milih lantai! 😤')
      }

      const useSkill = sub === 'skill'
      if (useSkill && player.stamina < classInfo.skill.staminaCost) {
        return sendActionNotice(m, client, {
          title: '⚡ Stamina Tidak Cukup',
          text: `Stamina kurang buat pakai *${classInfo.skill.name}* (Butuh *${classInfo.skill.staminaCost}⚡*, sisa *${player.stamina}⚡*)! Gunakan *Serang Biasa*.`,
          cmd: '.serang',
          buttons: [
            { label: '⚔️ Serang Biasa', id: '.serang' },
            { label: '🧪 Minum Potion', id: '.dungeon heal' },
            { label: '🏃 Kabur', id: '.kabur' }
          ],
          privateTargets: [player.jid, m.sender]
        })
      }

      const hit = calculatePlayerHit(stats, { useSkill, enemyDef: session.monster.def })
      session.monster.hp = Math.max(0, session.monster.hp - hit.totalDmg)

      const newStam = useSkill
        ? Math.max(0, player.stamina - classInfo.skill.staminaCost)
        : player.stamina

      // VICTORY
      if (session.monster.hp <= 0) {
        activeDungeons.delete(m.sender)

        const floorData = DUNGEONS[session.floor]
        const rewards = rollDungeonRewards(floorData, stats)
        const mapBonus = stats.mapInfo.id === 'puncak_naga' ? 1.30 : stats.mapInfo.id === 'gua_kristal' ? 1.15 : 1.0
        rewards.gold = Math.round(rewards.gold * mapBonus)
        rewards.exp = Math.round(rewards.exp * mapBonus)
        if (stats.mapInfo.id === 'puncak_naga' && Math.random() < 0.25) {
          rewards.obtainedItems.sisik_naga = (rewards.obtainedItems.sisik_naga || 0) + 1
        }

        useToolDurability(m.sender, 'weapon', 2)
        useToolDurability(m.sender, 'armor', 2)

        const postHealHp = Math.min(totalMaxHp, player.hp + hit.healAmount)
        updatePlayer(m.sender, {
          hp: postHealHp,
          stamina: newStam,
          dungeon_clears: (player.dungeon_clears || 0) + 1
        })

        addItemsBatch(m.sender, rewards.obtainedItems)
        const lvRes = addGoldAndExp(m.sender, rewards.gold, rewards.exp)
        const dgQuests = advanceQuestProgress(m.sender, 'dungeon', 1)

        const btn = new Button(client)
          .setTitle(`🏆 Lantai ${session.floor} Ditaklukkan`)
          .setBody(
            `Hmph, hebat juga! ${hit.skillName} milikmu ngasih *${hit.totalDmg} DMG*${hit.isCrit ? ' *(Critical!)*' : ''} dan numbangin *${session.monster.emoji} ${session.monster.name}*! 😤✨\n\n` +
            formatSection('🎁 *Hadiah Kemenangan*', [
              `🪙 *Gold:* +${formatGold(lvRes.goldGain ?? rewards.gold)}`,
              `✨ *EXP:* +${lvRes.expGain ?? rewards.exp} EXP`,
              `❤️ *HP:* ${lvRes.player.hp}/${totalMaxHp}  •  ⚡ *Stamina:* ${lvRes.player.stamina}/${lvRes.player.max_stamina}`
            ]) +
            `\n\n📦 *Item Diperoleh*\n${formatDropList(rewards.obtainedItems)}` +
            formatLevelUpBanner(lvRes) +
            formatQuestNotice(dgQuests)
          )
          .addReply(`🔁 Ulangi Lantai ${session.floor}`, `.dungeon start ${session.floor}`, { icon: 'REVIEW' })
          .addReply('🏰 Pilih Lantai', '.dungeon', { icon: 'REVIEW' })
          .addReply('🧪 Heal', '.heal', { icon: 'REVIEW' })
          .addReply('🏦 Simpan Gold', '.nabung all', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      // Giliran Monster Menyerang
      const shieldNow = hit.shieldTriggered || session.shieldActive
      const monsterDmg = calculateMonsterHit(session.monster, stats, shieldNow)
      const nextHp = player.hp + hit.healAmount - monsterDmg

      // DEFEAT
      if (nextHp <= 0) {
        activeDungeons.delete(m.sender)
        const penaltyGold = Math.min(500, Math.floor(player.gold * 0.10))

        updatePlayer(m.sender, {
          hp: 20,
          stamina: newStam,
          gold: Math.max(0, player.gold - penaltyGold)
        })

        const btn = new Button(client)
          .setTitle('💀 Kamu Tumbang di Dungeon')
          .setBody(
            `I-ih! Makanya jangan nekat kalau belum siap, baka! Untung sempat dievakuasi tim Guild! 😤💢\n\n` +
            formatSection('🚑 *Laporan Evakuasi*', [
              `👾 *Dikalahkan oleh:* ${session.monster.emoji} ${session.monster.name} (-${monsterDmg} HP)`,
              `💸 *Biaya Medis:* -${formatGold(penaltyGold)}`,
              `❤️ *HP Tersisa:* 20/${totalMaxHp}`
            ])
          )
          .addReply('🧪 Minum Potion', '.heal', { icon: 'REVIEW' })
          .addReply('🔨 Upgrade Alat', '.upgrade', { icon: 'REVIEW' })
        applyCommandFooter(btn)

        return btn.send(m.chat, { quoted: m.raw })
      }

      updatePlayer(m.sender, { hp: Math.min(totalMaxHp, nextHp), stamina: newStam })
      session.turn += 1
      session.shieldActive = hit.shieldTriggered

      session.logs = [
        `🗡️ Serangan (${hit.skillName})${hit.isCrit ? ' *Crit!*' : ''} ➔ *-${hit.totalDmg} HP*${hit.petDmg > 0 ? ` (+${hit.petDmg} Naga)` : ''}${hit.healAmount > 0 ? ` (+${hit.healAmount} HP)` : ''}`,
        `🐾 *${session.monster.name}* membalas ➔ *-${monsterDmg} HP*${shieldNow ? ' (Perisai 50%)' : ''}`
      ]

      const refreshed = getPlayerStats(m.sender)
      const hud = buildDungeonHud(client, session, refreshed)
      return sendPrivateButton(hud, m, client, [player.jid, m.sender])
    }

    // 4. Mulai Masuk Lantai Dungeon (.dungeon start [1-5] atau .dungeon [1-5])
    const floorArg = sub === 'start' ? parseInt(args[1] || '0', 10) : parseInt(sub || '0', 10)
    if (floorArg >= 1 && floorArg <= 5) {
      if (session) {
        const hud = buildDungeonHud(client, session, stats)
        return sendPrivateButton(hud, m, client, [player.jid, m.sender])
      }
      if (!await ensureMapAction(m, client, stats, 'dungeon')) return

      const floorData = DUNGEONS[floorArg]
      if (player.level < floorData.minLevel) {
        return m.reply(
          `🔒 *LANTAI ${floorArg} TERKUNCI*\n\n` +
          `Jangan sok jago deh! Untuk masuk *${floorData.name}*, minimal kamu harus *Level ${floorData.minLevel}* (Levelmu: Lv.${player.level})! 😤`
        )
      }

      if (player.hp <= 25) {
        return sendActionNotice(m, client, {
          title: '❤️ Darah Terlalu Tipis',
          text: `Darahmu tipis banget (*${player.hp}/${totalMaxHp} HP*)! Pulihkan dulu sebelum masuk Dungeon, baka!`,
          cmd: '.heal',
          buttons: [
            { label: '🧪 Minum Potion', id: '.heal potion 1' },
            { label: '🍷 Mega Potion', id: '.heal mega_potion 1' },
            { label: '🏥 Menu Heal', id: '.heal' }
          ]
        })
      }

      if (player.stamina < floorData.staminaCost) {
        return sendActionNotice(m, client, {
          title: '⚡ Stamina Kurang',
          text: `Butuh *${floorData.staminaCost}⚡* buat masuk Lantai ${floorArg} (Sisa: *${player.stamina}⚡*)!`,
          cmd: '.heal energy_drink 1',
          buttons: [
            { label: '⚡ Minum Energy', id: '.heal energy_drink 1' },
            { label: '🧪 Menu Heal', id: '.heal' }
          ]
        })
      }

      if (tools.weapon.durability <= 0) {
        return sendActionNotice(m, client, {
          title: '💥 Senjata Rusak',
          text: `Senjatamu rusak (*0/${tools.weapon.max_dur}*)! Perbaiki dulu sebelum masuk Dungeon!`,
          cmd: '.repair weapon',
          buttons: [
            { label: '🔧 Repair Senjata', id: '.repair weapon' },
            { label: '🔧 Repair Semua', id: '.repair all' }
          ]
        })
      }

      updatePlayer(m.sender, { stamina: player.stamina - floorData.staminaCost })

      const chosenMonster = floorData.monsters[randomInt(0, floorData.monsters.length - 1)]
      session = {
        floor: floorData.floor,
        dungeonName: floorData.name,
        turn: 1,
        shieldActive: false,
        monster: {
          ...chosenMonster,
          maxHp: chosenMonster.hp
        },
        logs: [
          `⚠️ Seekor *${chosenMonster.emoji} ${chosenMonster.name}* menghadang jalanmu!`
        ],
        startedAt: Date.now()
      }

      activeDungeons.set(m.sender, session)
      const refreshed = getPlayerStats(m.sender)
      const hud = buildDungeonHud(client, session, refreshed)
      return sendPrivateButton(hud, m, client, [player.jid, m.sender], {
        publicIntro: `🏰 @${player.jid.split('@')[0]} memasuki *Lantai ${floorData.floor}: ${floorData.name}*! _(Pertarungan berjalan secara privat ⚔️)_`,
        publicMentions: [player.jid]
      })
    }

    // 5. Menu Pilih Lantai Dungeon (.dungeon tanpa argumen)
    if (session) {
      const hud = buildDungeonHud(client, session, stats)
      return sendPrivateButton(hud, m, client, [player.jid, m.sender])
    }
    if (!await ensureMapAction(m, client, stats, 'dungeon')) return

    const floorSections = Object.values(DUNGEONS).map((d) => {
      const unlocked = player.level >= d.minLevel
      const statusText = unlocked ? '✅ Terbuka' : `🔒 Min Lv.${d.minLevel}`
      return formatSection(`${d.emoji} *Lantai ${d.floor}: ${d.name}* (${statusText})`, [
        `*Monster:* ${d.monsters.map((m) => `${m.name} (${m.hp} HP)`).join(' / ')}`,
        `*Hadiah:* ${d.rewards.gold[0].toLocaleString('id-ID')} - ${formatGold(d.rewards.gold[1])} & ${d.rewards.exp[0]}+ EXP`
      ])
    })

    const body =
      `Pilih lantai Dungeon yang sesuai sama kekuatanmu! Jangan maksain masuk lantai atas kalau belum kuat ya, baka! 😤🏰\n\n` +
      `👤 *${player.name}* (Lv.${player.level}) • ❤️ ${player.hp}/${totalMaxHp} • ⚡ ${player.stamina}/${player.max_stamina}\n\n` +
      floorSections.join('\n\n')

    const btn = new Button(client)
      .setTitle('🏰 Gerbang Dungeon')
      .setBody(body)

    for (const d of Object.values(DUNGEONS)) {
      if (player.level >= d.minLevel) {
        btn.addReply(`${d.emoji} Lantai ${d.floor}`, `.dungeon start ${d.floor}`, { icon: 'REVIEW' })
      }
    }
    btn.addReply('🐲 Boss Raid', '.raid', { icon: 'REVIEW' })
    btn.addReply('🧪 Heal', '.heal', { icon: 'REVIEW' })
    applyCommandFooter(btn)

    return btn.send(m.chat, { quoted: m.raw })
  }
}

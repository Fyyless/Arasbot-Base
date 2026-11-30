// src/groupParticipant.js

import chalk from 'chalk'
import fs from 'fs'
import { config } from '../settings.js'
import { Button } from '../lib/messageBuilder.js'
import { isGroupFeatureEnabled, getGroupGreeting } from '../db/group.js'
import { getCachedGroupMetadata, getGroupMetadata } from '../db/groupCache.js'

async function sendAudioMedia(client, jid, input) {
  if (!input) return
  try {
    let buffer
    if (Buffer.isBuffer(input)) {
      buffer = input
    } else if (typeof input === 'string') {
      if (/^https?:\/\//i.test(input)) {
        const res = await fetch(input)
        if (!res.ok) return
        buffer = Buffer.from(await res.arrayBuffer())
      } else if (fs.existsSync(input)) {
        buffer = fs.readFileSync(input)
      } else {
        return
      }
    } else {
      return
    }

    await client.message.send(jid, {
      type: 'audio',
      media: buffer,
      mimetype: 'audio/mp4',
      ptt: false
    })
    console.log(chalk.blue(`[GROUP PARTICIPANT] Berhasil kirim audio pengiring di ${jid}`))
  } catch (err) {
    console.error(chalk.yellow('[GROUP PARTICIPANT] Gagal kirim audio pengiring:'), err?.message || err)
  }
}

function getGreeting() {
  const hour = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' })
  ).getHours()
  if (hour >= 4 && hour < 11) return 'Pagi'
  if (hour >= 11 && hour < 15) return 'Siang'
  if (hour >= 15 && hour < 18) return 'Sore'
  return 'Malam'
}

function getJakartaDate() {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date())
}

function getJakartaDay() {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long'
  }).format(new Date())
}

function getJakartaTime() {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(new Date()) + ' WIB'
}

export function resolveVariables(text, { participant, group, desc, size }) {
  if (!text || typeof text !== 'string') return ''
  const number = participant.split('@')[0].split(':')[0]
  return text
    .replace(/@name/g, `@${number}`)
    .replace(/@group/g, group || 'Grup')
    .replace(/@desc/g, desc || '-')
    .replace(/@size/g, String(size || '?'))
    .replace(/@greeting/g, getGreeting())
    .replace(/@date/g, getJakartaDate())
    .replace(/@day/g, getJakartaDay())
    .replace(/@time/g, getJakartaTime())
}

export async function handleGroupParticipant(event, client) {
  const jid = event?.groupJid || event?.chatJid
  const action = String(event?.action || '').toLowerCase()

  if (!jid || !['add', 'remove'].includes(action)) return

  const isWelcome = action === 'add'
  const isLeft = action === 'remove'

  // Periksa apakah ada mode welcome/left yang berstatus ON di grup ini
  const useVid = isWelcome
    ? isGroupFeatureEnabled(jid, 'welcomevid')
    : isGroupFeatureEnabled(jid, 'leftvid')
  const useImg = isWelcome
    ? isGroupFeatureEnabled(jid, 'welcomeimg')
    : isGroupFeatureEnabled(jid, 'leftimg')
  const useTxt = isWelcome
    ? isGroupFeatureEnabled(jid, 'welcome')
    : isGroupFeatureEnabled(jid, 'left')

  if (!useVid && !useImg && !useTxt) return

  // Periksa teks kustom dari database (tanpa template bawaan)
  const greetings = getGroupGreeting(jid)
  const customText = isWelcome ? greetings?.welcome_text : greetings?.left_text
  if (!customText || !customText.trim()) return

  // Filter agar tidak menyapa bot sendiri
  const creds = client.getCredentials?.()
  const botPn = creds?.meJid?.split(':')[0]?.split('@')[0]
  const botLid = creds?.meLid?.split(':')[0]?.split('@')[0]

  const rawParticipants = event?.participants || []
  const targets = rawParticipants.filter((p) => {
    const rawId = typeof p === 'string' ? p : p?.jid || p?.lidJid || p?.phoneJid || ''
    const num = rawId.split(':')[0].split('@')[0]
    return num && num !== botPn && num !== botLid
  })

  if (!targets.length) return

  // Dapatkan metadata grup terkini untuk resolusi variabel
  let groupMeta = getCachedGroupMetadata(jid)
  if (!groupMeta) {
    groupMeta = await getGroupMetadata(jid, client).catch(() => null)
  }

  const groupName = groupMeta?.subject || 'Grup'
  const groupDesc = groupMeta?.desc || groupMeta?.description || '-'
  const groupSize = String(groupMeta?.participants?.length || '?')

  const btnLabel = isWelcome ? 'Selamat Datang 👋' : 'Sampai Jumpa 👋'
  const mediaUrl = isWelcome
    ? (useVid ? config.welcomeLeft?.welcomevid : (useImg ? config.welcomeLeft?.welcomeimg : null))
    : (useVid ? config.welcomeLeft?.leftvid : (useImg ? config.welcomeLeft?.leftimg : null))

  for (const target of targets) {
    const participantJid = typeof target === 'string' ? target : target?.jid || target?.id || target?.phoneJid || String(target)
    const cleanJid = participantJid.includes('@') ? participantJid : `${participantJid}@s.whatsapp.net`

    const resolvedText = resolveVariables(customText, {
      participant: cleanJid,
      group: groupName,
      desc: groupDesc,
      size: groupSize
    })

    const footerText = 'Project By Les | Owner'

    const quotedWelcomeLeft = {
      key: {
        fromMe: false,
        participant: '0@s.whatsapp.net',
        remoteJid: '120363400662819774@g.us',
      },
      message: {
        newsletterAdminInviteMessage: {
          newsletterJid: '12345678@newsletter',
          newsletterName: 'Les Store',
          caption: 'Script Masih Project | Owner',
        },
      },
    }

    try {
      await client.presence.sendChatstate(jid, { state: 'composing' }).catch(() => {})
      await new Promise((res) => setTimeout(res, 1200))

      const btn = new Button(client)
        .setBody(resolvedText)
        .setFooter(footerText)
        .addReply(btnLabel, isWelcome ? 'selamat_datang' : 'sampai_jumpa', { icon: 'REVIEW' })
        .setContextInfo({ mentionedJid: [cleanJid] })

      if (useVid && mediaUrl) {
        btn.setVideo(mediaUrl, { gifPlayback: true })
      } else if (useImg && mediaUrl) {
        btn.setImage(mediaUrl)
      }

      await btn.send(jid, { quoted: quotedWelcomeLeft })
      console.log(chalk.green(`[GROUP PARTICIPANT] Berhasil kirim ${isWelcome ? 'welcome' : 'left'} ke ${cleanJid} di ${jid}`))
    } catch (btnErr) {
      console.error(chalk.yellow(`[GROUP PARTICIPANT] Gagal kirim via button, fallback ke pesan biasa:`), btnErr?.message || btnErr)

      try {
        const fallbackCaption = `${resolvedText}\n\n_${footerText}_`
        if (useVid && mediaUrl) {
          await client.message.send(jid, {
            type: 'video',
            media: mediaUrl,
            caption: fallbackCaption,
            gifPlayback: true,
            mentions: [cleanJid]
          }, { quote: quotedWelcomeLeft })
        } else if (useImg && mediaUrl) {
          await client.message.send(jid, {
            type: 'image',
            media: mediaUrl,
            caption: fallbackCaption,
            mentions: [cleanJid]
          }, { quote: quotedWelcomeLeft })
        } else {
          await client.message.send(jid, fallbackCaption, {
            mentions: [cleanJid],
            quote: quotedWelcomeLeft
          })
        }
      } catch (fallbackErr) {
        console.error(chalk.red(`[GROUP PARTICIPANT] Fallback pesan biasa juga gagal:`), fallbackErr?.message || fallbackErr)
      }
    }

    // Jika mode video aktif, kirim audio pengiring setelah video terkirim
    if (useVid) {
      const audioUrl = isWelcome
        ? config.welcomeLeft?.welcomeaudio
        : config.welcomeLeft?.leftaudio
      if (audioUrl) {
        await sendAudioMedia(client, jid, audioUrl)
      }
    }
  }
}


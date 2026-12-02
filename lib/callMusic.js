// lib/callMusic.js
// YouTube search + ytmp3 untuk audio group call (api.arasbot.my.id).

import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { config } from '../settings.js'

const API_BASE = 'https://api.arasbot.my.id'
const API_KEY = process.env.ARASBOT_API_KEY || config.apikey || 'arasbot'
const MAX_AUDIO_BYTES = 80 * 1024 * 1024

async function apiJson(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(30000),
    headers: { accept: 'application/json' }
  })

  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(`Response API bukan JSON (HTTP ${res.status}).`)
  }

  if (!res.ok || data?.status === false || data?.error) {
    const message = data?.error?.message || data?.message || data?.error || `HTTP ${res.status}`
    throw new Error(String(message))
  }

  return data
}

export async function searchYouTube(query) {
  const q = String(query || '').trim()
  if (!q) throw new Error('Query lagu kosong.')

  const url =
    `${API_BASE}/api/v1/search/youtube` +
    `?apikey=${encodeURIComponent(API_KEY)}&query=${encodeURIComponent(q)}`

  const data = await apiJson(url)
  const list = Array.isArray(data?.result) ? data.result : []
  if (!list.length) throw new Error(`Lagu "${q}" tidak ditemukan.`)
  return list[0]
}

export async function resolveYtMp3(videoUrl) {
  if (!videoUrl) throw new Error('URL video kosong.')

  const url =
    `${API_BASE}/api/v1/download/ytmp3` +
    `?apikey=${encodeURIComponent(API_KEY)}&url=${encodeURIComponent(videoUrl)}`

  const data = await apiJson(url)
  const item = data?.result
  if (!item?.download) throw new Error('API tidak mengembalikan link MP3.')
  return item
}

export async function downloadYtMp3(item) {
  const base = String(item.download)
  const sep = base.includes('?') ? '&' : '?'
  const url = `${base}${sep}apikey=${encodeURIComponent(API_KEY)}`

  const res = await fetch(url, {
    signal: AbortSignal.timeout(120000),
    headers: { accept: 'audio/mpeg,audio/*,*/*' }
  })
  if (!res.ok) throw new Error(`Gagal unduh MP3: HTTP ${res.status}`)

  const declared = Number(res.headers.get('content-length') || 0)
  if (declared > MAX_AUDIO_BYTES) throw new Error('File MP3 terlalu besar.')

  const bytes = Buffer.from(await res.arrayBuffer())
  if (!bytes.length) throw new Error('File MP3 kosong.')
  if (bytes.length > MAX_AUDIO_BYTES) throw new Error('File MP3 terlalu besar.')

  const file = path.join(
    os.tmpdir(),
    `arasbot-call-${Date.now()}-${Math.random().toString(16).slice(2)}.mp3`
  )
  await fsp.writeFile(file, bytes)
  return { file, bytes: bytes.length }
}

export async function prepareYouTubeAudio(query) {
  const track = await searchYouTube(query)
  const videoUrl = track.url || `https://www.youtube.com/watch?v=${track.videoId}`
  const mp3 = await resolveYtMp3(videoUrl)
  const audio = await downloadYtMp3(mp3)

  return {
    file: audio.file,
    bytes: audio.bytes,
    title: mp3.title || track.title || query,
    author: mp3.author || track.channel || null,
    duration: mp3.duration || track.duration || null,
    thumbnail: mp3.thumbnail || track.thumbnail || null,
    source: track.url || mp3.source || videoUrl
  }
}
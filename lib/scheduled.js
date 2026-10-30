import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import chalk from 'chalk'
import { getGroupsWithFeature, getAllActiveGroupSchedules } from '../db/group.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STORE_DIR = path.join(__dirname, '..', 'store')
const AUDIO_DIR = path.join(STORE_DIR, 'audio')

if (!fs.existsSync(AUDIO_DIR)) {
  fs.mkdirSync(AUDIO_DIR, { recursive: true })
}

// URL Audio Adzan Sesuai Permintaan
const AUDIO_URLS = {
  subuh: 'https://api.autoresbot.com/mp3/azan-subuh.m4a',
  umum: 'https://api.autoresbot.com/mp3/azan-umum.m4a'
}

// 6 Waktu Sholat yang Diambil
export const PRAYER_NAMES = ['subuh', 'dhuha', 'dzuhur', 'ashar', 'maghrib', 'isya']

export const PRAYER_LABELS = {
  subuh: 'Subuh 🌌',
  dhuha: 'Dhuha ☀️',
  dzuhur: 'Dzuhur 🌤️',
  ashar: 'Ashar ⛅',
  maghrib: 'Maghrib 🌇',
  isya: 'Isya 🌙'
}

// Cache jadwal sholat harian di memori agar hemat kuota/API call
let cachedSchedule = null
let cachedDate = ''
let lastNotifiedKey = ''

/**
 * Format Quoted Scheduled Sesuai Request User (Ringan & Zero RAM Thumbnail)
 * @param {string} jid
 * @returns {object} WhatsApp message quoted structure
 */
export const quotedScheduled = (jid) => ({
  key: {
    fromMe: false,
    participant: '0@s.whatsapp.net',
    remoteJid: '120363400662819774@g.us'
  },
  message: {
    locationMessage: {
      name: 'Asia/Jakarta'
    }
  }
})

/**
 * Helper Mendapatkan Tanggal & Waktu Jakarta Saat Ini
 */
export function getJakartaCurrent() {
  const now = new Date()
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now) // format: YYYY-MM-DD

  const timeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(now) // format: HH:mm

  return { dateStr, timeStr }
}

/**
 * Mengambil Jadwal Sholat dari API Arasbot (Tanpa fallback API lain)
 * Endpoint: https://api.arasbot.my.id/api/islami/jadwalsholat
 * Mengambil 6 waktu: subuh, dhuha, dzuhur, ashar, maghrib, isya
 */
export async function getTodayPrayerTimes(forceRefresh = false) {
  const { dateStr } = getJakartaCurrent()

  if (!forceRefresh && cachedSchedule && cachedDate === dateStr) {
    return cachedSchedule
  }

  try {
    const res = await fetch('https://api.arasbot.my.id/api/islami/jadwalsholat', {
      signal: AbortSignal.timeout(15000)
    })
    if (res.ok) {
      const data = await res.json()
      const j = data?.result?.jadwal
      if (j?.subuh && j?.dzuhur) {
        cachedDate = dateStr
        cachedSchedule = {
          date: j.date || dateStr,
          subuh: j.subuh,
          dhuha: j.dhuha || '06:00',
          dzuhur: j.dzuhur,
          ashar: j.ashar,
          maghrib: j.maghrib,
          isya: j.isya
        }
        console.log(chalk.green(`[PRAYER API] Berhasil memuat jadwal sholat Jakarta hari ini (${dateStr}) via Arasbot API.`))
        return cachedSchedule
      }
    }
  } catch (err) {
    console.error(chalk.red('[PRAYER API] Gagal memuat jadwal sholat via Arasbot API:'), err?.message || err)
  }

  return cachedSchedule || null
}

/**
 * Mencari Jadwal Sholat Berdasarkan Nama Kota via Arasbot API
 * @param {string} cityQuery - Nama kota (misal: "surabaya", "bandung", "medan")
 */
export async function getPrayerTimesByCity(cityQuery = 'jakarta') {
  const cleanQuery = String(cityQuery || '').trim().toLowerCase() || 'jakarta'

  try {
    const url = `https://api.arasbot.my.id/api/islami/jadwalsholat?kota=${encodeURIComponent(cleanQuery)}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(15000)
    })
    if (res.ok) {
      const data = await res.json()
      if (data?.status && data?.result?.jadwal) {
        const r = data.result
        const j = r.jadwal
        return {
          location: r.lokasi || cleanQuery.toUpperCase(),
          daerah: r.daerah || '',
          date: j.tanggal || j.date || '',
          imsak: j.imsak || '',
          subuh: j.subuh,
          terbit: j.terbit || '',
          dhuha: j.dhuha || '06:00',
          dzuhur: j.dzuhur,
          ashar: j.ashar,
          maghrib: j.maghrib,
          isya: j.isya
        }
      }
    }
  } catch (err) {
    console.error(chalk.red(`[PRAYER API] Gagal mengambil jadwal sholat kota "${cleanQuery}":`), err?.message || err)
  }

  return null
}

/**
 * Mengambil Buffer Audio Adzan (Download & Cache Lokal)
 */
async function getAdzanAudioBuffer(prayerName) {
  const isSubuh = prayerName === 'subuh'
  const fileName = isSubuh ? 'azan-subuh.m4a' : 'azan-umum.m4a'
  const filePath = path.join(AUDIO_DIR, fileName)
  const url = isSubuh ? AUDIO_URLS.subuh : AUDIO_URLS.umum

  // 1. Jika file sudah ada di disk, baca langsung dari lokal (cepat & hemat kuota)
  if (fs.existsSync(filePath)) {
    try {
      return fs.readFileSync(filePath)
    } catch {}
  }

  // 2. Download dan simpan ke disk
  try {
    console.log(chalk.cyan(`[ADZAN AUDIO] Mengunduh audio ${fileName}...`))
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const arrayBuf = await res.arrayBuffer()
    const buffer = Buffer.from(arrayBuf)
    fs.writeFileSync(filePath, buffer)
    return buffer
  } catch (err) {
    console.error(chalk.red(`[ADZAN AUDIO] Gagal mengunduh audio ${fileName}:`), err?.message || err)
    return null
  }
}

/**
 * Menyusun Teks Pengingat Sholat
 */
function createPrayerMessage(prayerName, timeStr) {
  const label = PRAYER_LABELS[prayerName] || prayerName.toUpperCase()

  if (prayerName === 'dhuha') {
    return (
      `🌤️ *PENGINGAT WAKTU DHUHA*\n\n` +
      `Assalamu'alaikum Warahmatullahi Wabarakatuh.\n` +
      `Udah masuk waktu Dhuha nih buat wilayah *DKI Jakarta & sekitarnya* (\`${timeStr} WIB\`).\n\n` +
      `_Sempatkan sholat Dhuha minimal 2 rakaat ya! Jangan sibuk urusan dunia terus sampai lupa ibadah, baka! 😤🕌✨_`
    )
  }

  return (
    `🕌 *PANGGILAN ADZAN & SHOLAT ${label.toUpperCase()}*\n\n` +
    `Assalamu'alaikum Warahmatullahi Wabarakatuh.\n` +
    `Udah masuk waktu sholat *${label}* nih buat wilayah *DKI Jakarta & sekitarnya* (\`${timeStr} WIB\`).\n\n` +
    `_Hmph! Tinggalin dulu urusan kalian, cepetan ambil wudhu terus sholat! Jangan malas-malasan, baka! 😤🕌✨_`
  )
}

/**
 * Mengirimkan Notifikasi Waktu Sholat & Audio Adzan ke Seluruh Grup yang Mengaktifkannya
 */
export async function triggerPrayerAnnouncement(sock, prayerName, timeStr = '') {
  if (!sock) return

  const targetGroups = getGroupsWithFeature('waktusholat')
  if (!targetGroups || !targetGroups.length) {
    console.log(chalk.gray(`[PRAYER] Waktu sholat ${prayerName} tiba, namun tidak ada grup dengan fitur waktusholat aktif.`))
    return
  }

  console.log(chalk.magenta.bold(`\n🕌 [PRAYER] Mengirim notifikasi waktu sholat ${prayerName} ke ${targetGroups.length} grup...`))

  const messageText = createPrayerMessage(prayerName, timeStr)
  const audioBuffer = await getAdzanAudioBuffer(prayerName)

  for (const jid of targetGroups) {
    try {
      const quote = quotedScheduled(jid)

      // 1. Kirim pesan teks pengingat sholat dengan quote custom
      await sock.message.send(jid, {
        conversation: messageText
      }, {
        quote
      })

      // 2. Kirim audio adzan (subuh atau umum)
      if (audioBuffer) {
        await sock.message.send(jid, {
          type: 'audio',
          media: audioBuffer,
          mimetype: 'audio/mp4',
          ptt: false
        }, {
          quote
        })
      }

      // Jeda 600ms antar grup agar koneksi aman dan tidak dianggap spam
      await new Promise((resolve) => setTimeout(resolve, 600))
    } catch (err) {
      console.error(chalk.red(`[PRAYER] Gagal kirim ke ${jid}:`), err?.message || err)
    }
  }

  console.log(chalk.green(`[PRAYER] Selesai menyiarkan waktu sholat ${prayerName}.\n`))
}

// Tracking eksekusi jadwal grup per-menit agar tidak terulang
const processedGroupSchedules = new Set()
let lastCleanedDate = ''

/**
 * Eksekusi Aksi Buka / Tutup Grup Otomatis
 */
async function executeGroupAutoSetting(sock, jid, isClose, timeStr) {
  try {
    if (sock.group?.setSetting) {
      await sock.group.setSetting(jid, 'announcement', isClose)
    } else if (sock.groupSettingUpdate) {
      await sock.groupSettingUpdate(jid, isClose ? 'announcement' : 'not_announcement')
    } else {
      return
    }

    const quote = quotedScheduled(jid)
    const messageText = isClose
      ? `Hmph! Udah jam *${timeStr} WIB* tahu! Waktunya grup ini aku KUNCI! 🔒🤐\n\n` +
        `Mulai sekarang cuma para Admin yang boleh ngomong. Kalian member biasa mending langsung tidur dan istirahat sana, jangan begadang terus bikin aku khawatir, b-baka! 😤💤`
      : `Hmph! Bangun woy, udah jam *${timeStr} WIB* nih! Grupnya resmi aku BUKA lagi! 🔓📢\n\n` +
        `Sekarang kalian semua udah bebas ngobrol lagi. Tapi awas aja kalau ada yang berani nyampah atau bikin rusuh, langsung aku jewer tahu! 😤✨`

    await sock.message.send(jid, {
      conversation: messageText
    }, {
      quote
    })

    console.log(chalk.green(`[SCHEDULED GROUP] Berhasil ${isClose ? 'menutup' : 'membuka'} grup ${jid} (${timeStr} WIB).`))

    // Jeda aman antar grup
    await new Promise((resolve) => setTimeout(resolve, 500))
  } catch (err) {
    console.error(chalk.red(`[SCHEDULED GROUP] Gagal ${isClose ? 'menutup' : 'membuka'} grup ${jid}:`), err?.message || err)
  }
}

/**
 * Pengecekan Jadwal Otomatis Buka & Tutup Grup
 */
export async function checkGroupAutoOpenClose(sock, dateStr, timeStr) {
  if (!sock) return

  // Reset pelacak setiap pergantian hari
  if (lastCleanedDate !== dateStr) {
    processedGroupSchedules.clear()
    lastCleanedDate = dateStr
  }

  const activeSchedules = getAllActiveGroupSchedules()
  if (!activeSchedules || !activeSchedules.length) return

  for (const { jid_group: jid, open_time, close_time } of activeSchedules) {
    // 1. Jadwal Buka
    if (open_time && open_time === timeStr) {
      const triggerKey = `${dateStr}:${jid}:open:${timeStr}`
      if (!processedGroupSchedules.has(triggerKey)) {
        processedGroupSchedules.add(triggerKey)
        await executeGroupAutoSetting(sock, jid, false, timeStr)
      }
    }

    // 2. Jadwal Tutup
    if (close_time && close_time === timeStr) {
      const triggerKey = `${dateStr}:${jid}:close:${timeStr}`
      if (!processedGroupSchedules.has(triggerKey)) {
        processedGroupSchedules.add(triggerKey)
        await executeGroupAutoSetting(sock, jid, true, timeStr)
      }
    }
  }
}

let isSchedulerRunning = false

/**
 * Memulai Background Scheduler Waktu Sholat & Jadwal Grup (Cek tiap 30 detik)
 * @param {object} sock - Client socket Zapo-JS
 */
export function startPrayerScheduler(sock) {
  if (isSchedulerRunning) return
  isSchedulerRunning = true

  // Fetch jadwal sholat hari ini saat startup
  getTodayPrayerTimes().catch(() => {})

  const timer = setInterval(async () => {
    try {
      const { dateStr, timeStr } = getJakartaCurrent()

      // 1. Jadwal Sholat
      const schedule = await getTodayPrayerTimes()
      if (schedule) {
        for (const prayer of PRAYER_NAMES) {
          const prayerTime = schedule[prayer]
          if (!prayerTime) continue

          // Bandingkan jam:menit (misal: "04:14" === "04:14")
          if (prayerTime === timeStr) {
            const triggerKey = `${dateStr}:${prayer}`
            if (lastNotifiedKey !== triggerKey) {
              lastNotifiedKey = triggerKey
              await triggerPrayerAnnouncement(sock, prayer, timeStr)
            }
            break
          }
        }
      }

      // 2. Jadwal Buka & Tutup Grup Otomatis
      await checkGroupAutoOpenClose(sock, dateStr, timeStr)
    } catch (err) {
      console.error(chalk.red('[SCHEDULER ERROR]:'), err?.message || err)
    }
  }, 30000)

  timer.unref()
  console.log(chalk.cyan('[SCHEDULER] Pengingat Sholat & Jadwal Grup aktif (Cek per-30 detik).'))
}



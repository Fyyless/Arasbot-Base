// settings.js

/**
 * Pengaturan Bot WhatsApp Arasbot
 * 
 * Silakan ubah pengaturan di bawah ini sesuai kebutuhanmu.
 * Jangan hapus atau ubah nama properti yang ada, karena bisa menyebabkan bot error.
 * 
 * Copyright (c) 2026 Arasbot
 * Copyright (c) 2026 LeseX
 */

// Informasi Bot & Owner
const NAME_BOT = 'Arasbot'
const NOMOR_BOT = '6282359613490' // Ganti dengan nomor WhatsApp bot kamu
const NAME_OWNER = 'Les'
const NOMOR_OWNER = '6282230763702' // Ganti dengan nomor WhatsApp kamu

// Konfigurasi Koneksi Bot
const CONNECTION_PAIRING = true // Jika true, bot akan menggunakan pairing code untuk koneksi, jika false, bot akan menggunakan QR code
const MAX_MESSAGE_AGE = 0 // 0 = buang semua pesan dari offline queue (saat bot mati). >0 = batas umur pesan (detik) yang masih dibales
const CUSTOM_PAIRING = 'DEVLESEX' // 8 karakter alfanumerik (tanpa I, O, U, 0) atau kosongkan
const NO_PREFIX = true // Jika true, bot akan merespon semua pesan tanpa prefix, jika false, bot hanya merespon pesan dengan prefix yang ditentukan
const PREFIX = ['.', '#', '!', '/'] // Prefix default untuk perintah bot (jika NO_PREFIX = false)

const APIKEY = 'arasbot'
const REPORT_ERROR = true // Jika true, bot akan mengirimkan laporan error ke nomor owner, jika false, bot tidak akan mengirimkan laporan error
const CD_ANTISPAM = 3000 // Cooldown perintah bot (dalam milidetik), untuk mencegah spam command

// Konfigurasi Group Call (VoIP)
// Butuh @zapo-js/voip >= 1.4.0 + @roamhq/wrtc + libmlow-wasm-fork
const VOIP = {
  enabled: true,             // false = plugin VoIP tidak dipasang
  autoAnswer: false,         // jawab otomatis group call
  allowlistGroups: [],       // [] = semua grup; isi groupJid untuk batasi autoAnswer
  maxDurationSec: 300,       // auto-leave setelah durasi ini (0 = tanpa batas)
  recordInbound: false       // rekam audio grup jadi WAV
}

// Konfigurasi Sticker Pack
const STICKER_PACKNAME = 'Arasbot' // Nama pack sticker default
const STICKER_AUTHOR = 'Les' // Nama author sticker default

// Konfigurasi Link Preview Card (Thumbnail & Metadata di pesan bot)
const LINK_PREVIEW = true // Jika true, bot akan menampilkan link preview card di pesan bot, jika false, bot tidak akan menampilkan link preview card
const TUMBHNAIL_PREVIEW = 'https://files.catbox.moe/d0qi9a.jpg' // URL thumbnail untuk link preview card
const URL_PREVIEW = 'https://api.arasbot.my.id' // URL untuk link preview card
const TITLE_PREVIEW = 'LeseX' // Judul untuk link preview card
const DESCRIPTION_PREVIEW = 'Rest Api Public' // Deskripsi untuk link preview card

// Konfigurasi Saluran WhatsApp (Newsletter forward)
const FORWARD_NEWSLETTER = true // Jika true, bot akan meneruskan pesan newsletter ke saluran WhatsApp, jika false, bot tidak akan meneruskan pesan newsletter
const ID_NEWSLETTER = '120363413765811343@newsletter' // ID saluran WhatsApp untuk newsletter
const NAME_NEWSLETTER = '- Arasbot | LeseX' // Nama saluran WhatsApp untuk newsletter

// Konfigurasi Media Default untuk Welcome & Left
// Jika ingin menggunakan media lokal, gunakan path file lokal (misal: './media/welcome.jpg')
// Jika ingin menggunakan media dari URL, gunakan URL media (misal: 'https://example.com/welcome.jpg')
const WELCOME_IMG = 'https://placehold.co/1280x720/png?text=Selamat+Datang' // Ganti dengan URL atau path file lokal untuk welcome image
const WELCOME_VID = 'https://files.catbox.moe/3mnf01.mp4' // Ganti dengan URL atau path file lokal untuk welcome video
const WELCOME_AUDIO = 'https://files.catbox.moe/r72kkk.mp3' // Ganti dengan URL atau path file lokal untuk welcome audio
const LEFT_IMG = 'https://placehold.co/1280x720/png?text=Sampai+Jumpa' // Ganti dengan URL atau path file lokal untuk left image
const LEFT_VID = 'https://files.catbox.moe/ho0pk0.mp4' // Ganti dengan URL atau path file lokal untuk left video
const LEFT_AUDIO = 'https://files.catbox.moe/yz8z9a.mp3' // Ganti dengan URL atau path file lokal untuk left audio

// Konfigurasi Template Pesan Respon
const pesan = {
  tunggu: 'I-ih sabar dikit napa! Lagi aku proses nih, jangan cerewet... 😤⏳',
  error: 'Ugh... terjadi kesalahan tahu! Bukan salahku ya, sistemnya yang rese! 💥😣',
  selesai: 'Hmph, udah beres tuh! Jangan GR dulu, aku lakuin ini bukan karena kamu ya! 😤✨',
  cooldown: 'B-Baka! Jangan spam napa sih?! Tunggu %s detik lagi baru boleh panggil aku! 💢😤',
  hanya_owner: 'Heeh?! Siapa kamu berani-berani nyentuh perintah ini?! Ini cuma boleh disentuh sama Tuanku tersayang tahu! 💢😳',
  hanya_group: 'Dasar nggak jelas! Perintah ini cuma bisa dipakai di dalam grup, baka! 😒💢',
  hanya_private: 'I-ih... jangan di sini! Pakai perintah ini di private chat aja berdua, malu tahu! 🫣💢',
  hanya_admin: 'Hmph! Sadar diri dong, kamu kan bukan Admin di grup ini! Jangan sok nyuruh-nyuruh aku! 😤💢',
  botAdmin: 'Gimana aku mau jalanin kalau aku belum kamu jadiin Admin?! Cepat jadiin aku Admin dulu, baka! 💢😣'
}

export const settings = {
  botName: NAME_BOT,
  ownerName: NAME_OWNER,
  owner: NOMOR_OWNER,
  prefixes: PREFIX,
  noprefix: NO_PREFIX,
  self: false,
  cooldownMs: CD_ANTISPAM,
  reportErrorToOwner: REPORT_ERROR,
  usePairingCode: CONNECTION_PAIRING,
  customPairing: CUSTOM_PAIRING,
  maxMessageAge: MAX_MESSAGE_AGE,
  botNumber: NOMOR_BOT,
  sticker: {
    packname: STICKER_PACKNAME,
    author: STICKER_AUTHOR
  },
  pesan: {
    wait: pesan.tunggu,
    error: pesan.error,
    done: pesan.selesai,
    cooldown: pesan.cooldown,
    ownerOnly: pesan.hanya_owner,
    groupOnly: pesan.hanya_group,
    privateOnly: pesan.hanya_private,
    adminOnly: pesan.hanya_admin,
    botAdmin: pesan.botAdmin
  },
  welcomeLeft: {
    welcomeimg: WELCOME_IMG,
    welcomevid: WELCOME_VID,
    welcomeaudio: WELCOME_AUDIO,
    leftimg: LEFT_IMG,
    leftvid: LEFT_VID,
    leftaudio: LEFT_AUDIO
  },
  linkPreview: {
    enabled: LINK_PREVIEW,
    thumbUrl: TUMBHNAIL_PREVIEW,
    linkUrl: URL_PREVIEW,
    title: TITLE_PREVIEW,
    description: DESCRIPTION_PREVIEW
  },
  newsletter: {
    enabled: FORWARD_NEWSLETTER,
    jid: ID_NEWSLETTER,
    name: NAME_NEWSLETTER,
    serverMessageId: 1
  },
  voip: VOIP,
  apikey: APIKEY
}

export const config = settings

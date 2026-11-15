// settings.js

export const settings = {
  botName: 'Arasbot',
  ownerName: 'Les',
  owner: '6282230763702', // Ganti dengan nomor WhatsApp kamu
  prefixes: ['.', '#', '!', '/'],
  noprefix: false, // Jika true, bot bisa merespon tanpa prefix
  self: false, // Jika true, bot hanya merespon owner

  // Anti-spam / Cooldown per command (milidetik)
  cooldownMs: 3000,
  

  // Lapor otomatis ke WhatsApp owner jika ada fitur/plugin yang error
  reportErrorToOwner: true,

  // Metadata Stiker WhatsApp (EXIF Watermark)
  sticker: {
    packname: 'Arasbot',
    author: 'Les'
  },

  // Konfigurasi koneksi
  usePairingCode: true,
  customPairing: 'DEVLESEX', // 8 karakter alfanumerik (tanpa I, O, U, 0) atau kosongkan
  botNumber: '6285124961927', // Nomor bot jika pakai pairing code otomatis (cth: '628xxx')

  // Template pesan respon (Persona Tsundere)
  pesan: {
    wait: 'I-ih sabar dikit napa! Lagi aku proses nih, jangan cerewet... 😤⏳',
    error: 'Ugh... terjadi kesalahan tahu! Bukan salahku ya, sistemnya yang rese! 💥😣',
    done: 'Hmph, udah beres tuh! Jangan GR dulu, aku lakuin ini bukan karena kamu ya! 😤✨',
    cooldown: 'B-Baka! Jangan spam napa sih?! Tunggu %s detik lagi baru boleh panggil aku! 💢😤',
    ownerOnly: 'Heeh?! Siapa kamu berani-berani nyentuh perintah ini?! Ini cuma boleh disentuh sama Tuanku tersayang tahu! 💢😳',
    groupOnly: 'Dasar nggak jelas! Perintah ini cuma bisa dipakai di dalam grup, baka! 😒💢',
    privateOnly: 'I-ih... jangan di sini! Pakai perintah ini di private chat aja berdua, malu tahu! 🫣💢',
    adminOnly: 'Hmph! Sadar diri dong, kamu kan bukan Admin di grup ini! Jangan sok nyuruh-nyuruh aku! 😤💢',
    botAdmin: 'Gimana aku mau jalanin kalau aku belum kamu jadiin Admin?! Cepat jadiin aku Admin dulu, baka! 💢😣'
  },

  // Media default untuk Welcome & Left (Image / Video URL atau path lokal)
  welcomeLeft: {
    welcomeimg: 'https://placehold.co/1280x720/png?text=Selamat+Datang',
    welcomevid: 'https://files.catbox.moe/3mnf01.mp4',
    welcomeaudio: 'https://files.catbox.moe/r72kkk.mp3', // Audio pengiring untuk welcome video (URL atau path file lokal)
    leftimg: 'https://placehold.co/1280x720/png?text=Sampai+Jumpa',
    leftvid: 'https://files.catbox.moe/ho0pk0.mp4',
    leftaudio: 'https://files.catbox.moe/yz8z9a.mp3'     // Audio pengiring untuk left video (URL atau path file lokal)
  },

  // Konfigurasi Link Preview Card (Thumbnail & Metadata di pesan bot m.reply)
  linkPreview: {
    enabled: true,
    thumbUrl: 'https://files.catbox.moe/5tgkff.jpg',
    linkUrl: 'https://github.com/VenzioLux',
    title: 'Kontol',
    description: 'Bokep'
  },

  // Konfigurasi Saluran WhatsApp (Newsletter forward di contextInfo)
  newsletter: {
    enabled: true,
    // Catatan: WhatsApp HANYA menampilkan nama saluran jika JID adalah Saluran WhatsApp asli
    // Format JID saluran: 120363xxxxxxxxxxxx@newsletter (18 digit angka).
    // Jika diisi dummy/asal, WhatsApp client otomatis menyembunyikan nama saluran & hanya tampil "Diteruskan".
    jid: '120363321948110599@newsletter',
    name: 'Les Store',
    serverMessageId: 1
  }
}

export const config = settings

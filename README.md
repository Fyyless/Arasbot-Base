<div align="center">
  <img src="https://api.arasbot.my.id/favicon.ico" alt="Arasbot" height="140" align="middle">
  &nbsp;&nbsp;<img src="https://api.iconify.design/lucide/x.svg?color=%238b949e&height=80" alt="x" height="80" align="middle">&nbsp;&nbsp;
  <img src="https://raw.githubusercontent.com/vinikjkkj/zapo-docs/master/logo/zapo-mark.png" alt="Zapo-JS" height="140" align="middle">
</div>

<h1 align="center">Arasbot Base</h1>

<p align="center"><strong>Base bot WhatsApp ringan & modular</strong>, dibangun di atas <a href="https://www.npmjs.com/package/zapo-js">Zapo-JS</a>. Arsitektur plugin yang bersih, sesi berbasis SQLite, dan hot-reload tanpa restart.</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%3E%3D%2020-3c873a?logo=node.js&logoColor=white" alt="Node">
  <img src="https://img.shields.io/badge/powered%20by-Zapo--JS-25D366?logo=whatsapp&logoColor=white" alt="Zapo-JS">
  <a href="https://api.arasbot.my.id"><img src="https://img.shields.io/badge/sponsor-REST%20API%20Arasbot-orange" alt="Sponsor: REST API Arasbot"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License">
</p>

---

## ⚡ Quick Start

```bash
# 1. Clone repository
git clone https://github.com/Fyyless/Arasbot-Base.git
cd Arasbot-Base

# 2. Install dependency
npm install

# 3. Sesuaikan settings.js (owner, botNumber, usePairingCode, dll)

# 4. Jalankan bot
npm start
```

Saat pertama dijalankan, masukkan **kode pairing** yang tampil di terminal ke WhatsApp (atau scan QR bila `usePairingCode: false`). Sesi tersimpan di `session/`, jadi restart berikutnya langsung tersambung. Detail lengkap ada di [Instalasi](#instalasi), [Konfigurasi](#konfigurasi), dan [Menjalankan](#menjalankan).

## Tentang

Arasbot adalah framework bot WhatsApp yang menitikberatkan pada **kesederhanaan** dan **modularitas**. Semua command adalah plugin mandiri — cukup drop satu file `.js` ke folder kategori, dan loader otomatis mengenalinya (plus hot-reload, tanpa perlu restart).

Proyek ini memakai **ESM** (`"type": "module"`), menyimpan sesi WhatsApp di SQLite, serta menyediakan utilitas bawaan: cooldown/anti-spam, kontrol akses, laporan error, link preview, dan auto-cleaner memori.

## Fitur

- **Koneksi fleksibel** — pairing code atau QR code.
- **Arsitektur plugin** — command terpisah per file, `category` diambil dari nama folder.
- **Hot-reload** — edit plugin langsung dimuat ulang di memori.
- **Kontrol akses** — owner, grup, chat pribadi, admin, bot-admin.
- **Anti-spam** — cooldown per command.
- **Laporan error** — otomatis dikirim ke owner.
- **Rich link preview** — card thumbnail + metadata di pesan bot, plus forward newsletter.
- **Pesan interaktif** — Button, Button V2, Carousel, AIRich, native flow, dan SPR (Send Private Relay).
- **Auto-cleaner memori** — WAL checkpoint SQLite + GC setiap 15 menit.
- **Pemetaan LID ⇄ nomor HP** dan cache metadata grup.
- **Filter offline queue ketat** — pesan sebelum bot terhubung tidak dibalas.

## Arsitektur

```text
                    ┌───────────────────────┐
        WhatsApp ──►│  Zapo-JS (WaClient)   │
                    └───────────┬───────────┘
                                │  event
          ┌─────────────────────┼─────────────────────┐
          ▼                     ▼                     ▼
   connectionHandler      messageHandler       groupEventHandler
   (pairing, reconnect,   (filter offline →    (cache metadata grup)
    status koneksi)        serialize → dispatch)
                                │
                                ▼
                        processCommand()
                     cooldown → hak akses
                                │
                                ▼
                    plugin.execute(m, ctx)
```

**Alur pesan masuk:**

1. `messageHandler` menerima event `message` dari client.
2. Pesan offline/backlog disaring (lihat *Penanganan Pesan Offline*).
3. `handler.js` men-*serialize* event menjadi objek `m` yang kaya (teks, media, quoted, aksi reply/react).
4. Command di-lookup dari `global.plugins`, lalu `processCommand` memeriksa cooldown & hak akses.
5. `plugin.execute(m, ctx)` dijalankan.

## Struktur Direktori

```text
.
├── index.js                  # Bootstrap: init memori → connect
├── handler.js                # Serializer pesan (objek m, quoted, aksi)
├── settings.js               # Konfigurasi bot
├── src/
│   ├── createClient.js       # Membuat WaClient + interceptor/relay
│   ├── connectionHandler.js  # Pairing/QR, reconnect, event koneksi
│   ├── messageHandler.js     # Filter offline, dispatch command, loader plugin
│   └── groupEventHandler.js  # Cache metadata grup
├── lib/
│   ├── loadPlugins.js        # Loader + hot-reload plugin
│   ├── cooldown.js           # Anti-spam per command
│   ├── errorReporter.js      # Laporan error ke owner
│   ├── memoryManager.js      # Auto-cleaner memori (WAL + GC)
│   ├── crmstore.js           # Store pesan (quoted, dll)
│   ├── messageInterceptor.js # Link preview + forward newsletter
│   ├── messageBuilder.js     # Builder pesan interaktif (Button, Carousel, AIRich, SPR)
│   ├── sendPrivateRelay.js   # Relay kirim privat selektif (SPR)
│   ├── paths.js              # Path absolut project
│   └── utils.js              # Helper umum (formatBytes, logServerInfo, dll)
├── db/
│   ├── contacts.js           # Pemetaan LID ⇄ nomor HP
│   └── groupCache.js         # Cache metadata grup
├── plugins/
│   └── bot/                  # Kategori plugin
│       ├── ping.js
│       ├── rss.js
│       └── runtime.js
├── session/                  # Sesi WhatsApp (gitignored)
└── store/                    # Database SQLite (gitignored)
```

## Tech Stack

| Teknologi | Peran |
| --- | --- |
| [Zapo-JS](https://www.npmjs.com/package/zapo-js) | Engine WhatsApp Web |
| `@zapo-js/store-sqlite` | Penyimpanan sesi (auth, signal, session) |
| `@zapo-js/media-utils` | Pemrosesan media (thumbnail, waveform, voice note) |
| `better-sqlite3` | Database lokal (kontak, grup, CRM) |
| `sharp` | Olah gambar (dashboard, thumbnail) |
| `fluent-ffmpeg` | Konversi media (sticker) |
| `chalk` + `qrcode-terminal` | Output konsol & QR |

## Instalasi

```bash
npm install
```

> Node.js **20+** disarankan. Bot dijalankan dengan flag `--expose-gc` (lihat `scripts.start`) agar auto-cleaner dapat memicu garbage collector.

## Konfigurasi

Semua pengaturan terpusat di `settings.js`:

| Field | Default | Keterangan |
| --- | --- | --- |
| `botName` | `Arasbot` | Nama bot |
| `ownerName` | `Les` | Nama owner |
| `owner` | `628xxxxxxxxxx` | Nomor owner (tanpa `+`) |
| `botNumber` | `628xxxxxxxxxx` | Nomor WhatsApp bot |
| `usePairingCode` | `true` | `true` = pairing code, `false` = QR |
| `customPairing` | `DEVLESEX` | 8 karakter pairing custom (tanpa I, O, U, 0) atau kosongkan |
| `prefixes` | `['.', '#', '!', '/']` | Prefix command |
| `noprefix` | `true` | `true` = command tanpa prefix juga direspon |
| `self` | `false` | `true` = hanya owner yang dilayani |
| `offlineSettleMs` | `5000` | Abaikan semua pesan selama X ms setelah connect |
| `cooldownMs` | `3000` | Cooldown global antar command (ms) |
| `reportErrorToOwner` | `true` | Kirim laporan error ke owner |
| `sticker` | `packname`, `author` | Metadata sticker |
| `pesan` | — | Template balasan (tunggu/error/done/cooldown/dll) |
| `linkPreview` | — | Card preview (thumbnail, URL, judul, deskripsi) |
| `newsletter` | — | Forward ke saluran WhatsApp |

## Menjalankan

```bash
npm start
```

Saat start akan tampil banner spesifikasi server, lalu (bila belum paired) kode pairing:

```text
────────────────────────────────────────
  Arasbot · SERVER INFO
────────────────────────────────────────
Node      : v24.20.0
Platform  : win32 (x64)
CPU       : AMD Ryzen 7 7735HS
Cores     : 16 @ 3.19 GHz
RAM       : 10.68 GB / 15.19 GB (70.3%)
Hostname  : Fyyless
Uptime    : 0d 6h 20m 45s
PID       : 820
────────────────────────────────────────

   KODE PAIRING ANDA:
      XXXX-XXXX
Tautkan HP dengan kode pairing di atas.
```

## Membuat Plugin

Buat file `.js` di bawah `plugins/<kategori>/`. Loader mendeteksi plugin dari field `command` (string) dan `execute` (function). Field `category` otomatis diisi dari nama folder. Simpan file → hot-reload langsung memuatnya.

```js
// plugins/bot/hello.js
export default {
  command: 'hello',
  alias: ['hai'],
  description: 'Contoh plugin sapaan',
  typing: true, // tampilkan status "mengetik"

  async execute(m, { client, args, plugins }) {
    await m.reply(`Halo ${m.pushName}! Argumen: ${args.join(' ')}`)
  }
}
```

### Objek `m`

| Bagian | Properti |
| --- | --- |
| Identitas | `sender`, `pushName`, `isOwner`, `isFromMe`, `senderDevice` |
| Chat | `chat`, `isGroup`, `groupName`, `isAdmin`, `isBotAdmin`, `isOwnerGroup` |
| Pesan | `text` / `body`, `type`, `isMedia`, `mediaType`, `caption`, `mentionedJid`, `quoted` |
| Command | `prefix`, `command`, `args` |
| Aksi | `m.reply(content, opts)`, `m.react(emoji)`, `m.download()`, `m.getQuotedObj()`, `m.groupMetadata(jid)` |
| Waktu | `timestamp` / `timestampSeconds` |

### Flag plugin

| Flag | Efek |
| --- | --- |
| `onlyOwner` / `ownerOnly` | Hanya owner |
| `onlyGroup` / `groupOnly` | Hanya di grup |
| `onlyPrivate` / `privateOnly` | Hanya di chat pribadi |
| `onlyAdmin` / `adminOnly` | Hanya admin grup |
| `onlyBotAdmin` / `botAdminOnly` | Bot harus admin grup |
| `wait` | Kirim pesan "tunggu" sebelum eksekusi |
| `typing` | Status "mengetik" selama eksekusi |

### Command bawaan

| Command | Alias | Fungsi |
| --- | --- | --- |
| `ping` | `p`, `test` | Cek latency & status bot |
| `rss` | `memory`, `mem`, `ram` | Penggunaan memori (`.rss clean` untuk pembersihan) |
| `runtime` | `uptime`, `rt`, `botrun` | Dashboard telemetri runtime (gambar) |

## Pesan Interaktif

Base ini sudah mendukung **pesan interaktif WhatsApp** lewat `lib/messageBuilder.js` (MessageBuilder v4.7) dan **SPR** lewat `lib/sendPrivateRelay.js`. Plugin tinggal meng-import-nya.

**Export `lib/messageBuilder.js`:**

| Export | Fungsi |
| --- | --- |
| `Button` | Native flow buttons: `quick_reply`, `cta_url`, `cta_copy`, `cta_call`, `single_select`, dll. |
| `ButtonV2` | Varian button generasi kedua (payload lebih fleksibel). |
| `Carousel` | Kartu geser horizontal berisi beberapa `Button`/card. |
| `AIRich` | Meta AI Rich response: teks, gambar, video, code block, tabel, produk, post, reels, widget, source, footer action — plus **live edit** (`sendEdit`) dan loading state. |
| `Toolkit` | Utilitas pembantu builder. |
| `generateWAMessageFromContent`, `prepareWAMessageMedia`, `generateMessageIDV2`, `relayWAMessage` | Kompatibilitas Baileys: bangun payload, siapkan media, buat message ID, relay pesan. |

**SPR** (`lib/sendPrivateRelay.js`) mengirim pesan grup secara privat ke target terpilih (`sPR` / `sendPrivateRelay`), dengan resolusi LID ⇄ nomor HP otomatis.

Contoh — native flow button:

```js
import { Button } from '../../lib/messageBuilder.js'

export default {
  command: 'menu',
  async execute(m, { client }) {
    const btn = new Button(client)
      .setTitle('🚀 Menu Bot')
      .setBody('Pilih aksi di bawah ini:')
      .setFooter('Arasbot x Zapo-JS')
      .addButton('quick_reply', { display_text: '▶️ Ping', id: '.ping' })
      .addButton('cta_url', { display_text: '🌐 Website', url: 'https://example.com' })
      .addButton('cta_copy', { display_text: '📋 Salin Kode', copy_code: 'ARASBOT2026' })

    return btn.send(m.chat)
  }
}
```

Contoh — Carousel (komposisi `Button.toCard()`):

```js
import { Button, Carousel } from '../../lib/messageBuilder.js'

const card = await new Button(client)
  .setTitle('Produk 1')
  .setBody('Detail item pertama')
  .setFooter('Rp 50.000')
  .setImage('https://placehold.co/600x400/png')
  .addButton('quick_reply', { display_text: 'Beli', id: '.beli 1' })
  .addButton('cta_url', { display_text: 'Detail', url: 'https://example.com' })
  .toCard()

await new Carousel(client)
  .setBody('Contoh pesan Carousel interaktif')
  .setFooter('Arasbot Carousel')
  .addCard([card])
  .send(m.chat)
```

Contoh — AIRich dengan live edit:

```js
import { AIRich } from '../../lib/messageBuilder.js'

const ai = new AIRich(client)
  .setTitle('Meta AI Assistant')
  .addText('Halo! Berikut contoh kode:')
  .addCode('javascript', `async function ping() {\n  return 'pong'\n}`)
  .addSuggest(['Mulai Tour', 'Coba Carousel'])

await ai.send(m.chat)
```

## Penanganan Pesan Offline

Pesan yang dikirim saat bot mati (offline queue) **tidak** dibalas. Guard berurutan di `src/messageHandler.js`:

1. **Grace window** — selama `offlineSettleMs` ms pertama setelah connect, semua pesan dibuang.
2. `event.offline` — buang bila stanza ditandai offline.
3. `offline_resume` — buang selama WA masih mem-flush antrean.
4. Belum/habis terhubung — buang.
5. Tanpa timestamp — buang.
6. Timestamp sebelum waktu connect — buang.

## Sponsor

Proyek ini didukung oleh **REST API Arasbot** — layanan API yang menjadi sponsor pengembangan bot ini.

<p align="center">
  <a href="https://api.arasbot.my.id"><img src="https://img.shields.io/badge/REST%20API-Arasbot-orange?style=for-the-badge" alt="REST API Arasbot"></a>
</p>

🔗 **https://api.arasbot.my.id**

## Lisensi

Dirilis di bawah [MIT License](./LICENSE) © 2026 Fyyless.

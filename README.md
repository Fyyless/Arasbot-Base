# Arasbot Base

Base bot WhatsApp minimalis, ditenagai [Zapo-JS](https://www.npmjs.com/package/zapo-js). Repo ini adalah versi bersih: **hanya berisi plugin kategori `bot`** — sisa logika fitur lain sudah dicabut.

## Fitur

- Koneksi WhatsApp via **pairing code** atau **QR**, sesi disimpan di SQLite (`session/session.sqlite`).
- Loader plugin otomatis + **hot-reload** (ubah file plugin langsung dimuat ulang tanpa restart).
- Sistem cooldown/anti-spam, kontrol akses (owner/grup/admin), laporan error ke owner.
- Rich link preview card + forward newsletter.
- Auto-cleaner memori (WAL checkpoint + GC) tiap 15 menit.
- Filter offline queue ketat: pesan yang masuk sebelum bot terhubung **tidak** dibalas.
- Baca identitas LID ⇄ nomor HP (cache kontak) + cache metadata grup.

### Command bawaan (`plugins/bot`)

| Command | Alias | Fungsi |
| --- | --- | --- |
| `ping` | `p`, `test` | Cek latency & status bot |
| `rss` | `memory`, `mem`, `ram` | Penggunaan memori; `.rss clean` untuk pembersihan manual |
| `runtime` | `uptime`, `rt`, `botrun` | Dashboard telemetri runtime (gambar) |

## Kebutuhan

- **Node.js 20+** (rekomendasi; ESM). `fs.statfsSync` butuh 18.15+.
- npm.
- OS: Windows / Linux / macOS.

## Instalasi

```bash
npm install
```

## Konfigurasi

Semua pengaturan di `settings.js`:

| Field | Default | Keterangan |
| --- | --- | --- |
| `botName` / `ownerName` | Arasbot / Les | Identitas bot & owner |
| `owner` | `6282230763702` | Nomor owner (tanpa `+`) |
| `botNumber` | `6282359613490` | Nomor WhatsApp bot |
| `usePairingCode` | `true` | `true` = pairing code, `false` = QR |
| `customPairing` | `DEVLESEX` | 8 karakter pairing custom (tanpa I, O, U, 0) atau kosongkan |
| `prefixes` / `noprefix` | `['.','#','!','/']` / `true` | Prefix command |
| `offlineSettleMs` | `5000` | Abaikan **semua** pesan selama X ms setelah connect (buang flush backlog offline). `0` = matikan |
| `cooldownMs` | `3000` | Cooldown global antar command (ms) |
| `reportErrorToOwner` | `true` | Kirim laporan error ke owner |
| `self` | `false` | `true` = bot hanya merespon owner |
| `sticker` | — | `packname` & `author` sticker |
| `pesan` | — | Template balasan (tunggu/error/done/cooldown/ownerOnly/dll) |
| `linkPreview` | — | Card preview (thumbnail, url, title, description) |
| `newsletter` | — | Forward ke saluran WhatsApp |

## Menjalankan

```bash
npm start
```

Saat start akan tampil banner **SERVER INFO**, lalu (kalau belum pairing) kode pairing:

```text
────────────────────────────────────────
  Arasbot · SERVER INFO
────────────────────────────────────────
Node      : v24.20.0
Platform  : win32 (x64)
CPU       : ...
...
────────────────────────────────────────

   KODE PAIRING ANDA:
      XXXX-XXXX
Tautkan HP dengan kode pairing di atas.
```

> Node dijalankan dengan `--expose-gc` (lihat `scripts.start` di `package.json`) agar auto-cleaner bisa memicu GC.

## Struktur

```text
.
├── index.js                  # Entry point (bootstrap + connect)
├── handler.js                # Serializer pesan (objek m, quoted, dll)
├── settings.js               # Konfigurasi
├── package.json
├── src/
│   ├── createClient.js       # Buat WaClient + pasang interceptor/relay
│   ├── connectionHandler.js  # Pairing/QR, reconnect, event koneksi
│   ├── messageHandler.js     # Filter offline, dispatch command, loader plugin
│   └── groupEventHandler.js  # Cache metadata grup
├── lib/
│   ├── loadPlugins.js        # Loader + hot-reload plugin
│   ├── cooldown.js           # Anti-spam
│   ├── errorReporter.js      # Laporan error ke owner
│   ├── memoryManager.js      # Auto-cleaner memori
│   ├── crmstore.js           # Store pesan (quoted/dll)
│   ├── messageInterceptor.js # Link preview + forward newsletter
│   ├── sendPrivateRelay.js   # Relay kirim privat selektif
│   ├── paths.js              # Path absolut project
│   └── utils.js              # Helper (formatBytes, logServerInfo, dll)
├── db/
│   ├── contacts.js           # Pemetaan LID ⇄ nomor HP
│   └── groupCache.js         # Cache metadata grup
├── plugins/
│   └── bot/                  # HANYA kategori bot
│       ├── ping.js
│       ├── rss.js
│       └── runtime.js
├── session/                  # (gitignored) sesi WhatsApp
└── store/                    # (gitignored) database SQLite
```

## Menambah Plugin

Taruh file `.js` di `plugins/<kategori>/`. Loader otomatis mengenali field `command` + `execute`, dan `category` diambil dari nama folder. Hot-reload aktif — simpan file langsung dimuat.

```js
// plugins/bot/hello.js
export default {
  command: 'hello',
  alias: ['hai'],
  description: 'Contoh plugin',
  // flag opsional:
  // onlyOwner, onlyGroup, onlyPrivate, onlyAdmin, onlyBotAdmin -> true
  // wait -> kirim pesan "tunggu" dulu, typing -> indikator mengetik
  typing: true,

  async execute(m, { client, args, plugins }) {
    await m.reply(`Halo ${m.pushName}! Argumen: ${args.join(' ')}`)
  }
}
```

### Objek `m`

- **Identitas**: `sender`, `pushName`, `isOwner`, `isFromMe`, `senderDevice`
- **Chat**: `chat`, `isGroup`, `groupName`, `isAdmin`, `isBotAdmin`, `isOwnerGroup`
- **Pesan**: `text`/`body`, `type`, `isMedia`, `mediaType`, `caption`, `mentionedJid`, `quoted`
- **Command**: `prefix`, `command`, `args`
- **Aksi**: `m.reply(content, opts)`, `m.react(emoji)`, `m.download()`, `m.getQuotedObj()`, `m.groupMetadata(jid)`
- **Waktu**: `timestamp` / `timestampSeconds`

### Flag plugin

| Flag | Efek |
| --- | --- |
| `onlyOwner` / `ownerOnly` | Hanya owner |
| `onlyGroup` / `groupOnly` | Hanya di grup |
| `onlyPrivate` / `privateOnly` | Hanya di chat pribadi |
| `onlyAdmin` / `adminOnly` | Hanya admin grup |
| `onlyBotAdmin` / `botAdminOnly` | Bot harus admin |
| `wait` | Kirim pesan "tunggu" sebelum eksekusi |
| `typing` | Tampilkan status "mengetik" selama eksekusi |

## Penanganan Pesan Offline

Repo ini memakai mode **ketat**: pesan yang dikirim saat bot mati (offline queue) **selalu dibuang**, tidak ada opsi membalas pesan lama. Guard berurutan di `src/messageHandler.js`:

1. **Grace window** — selama `offlineSettleMs` ms pertama setelah connect, semua pesan dibuang (menelan flush backlog).
2. `event.offline` — dibuang bila stanza ditandai offline.
3. `offline_resume` — dibuang selama WA masih mem-flush antrean.
4. Belum/habis connected — dibuang.
5. Tanpa timestamp — dibuang.
6. Timestamp sebelum connect — dibuang.

## Catatan

- `session/`, `store/`, `node_modules/` masuk `.gitignore` — jangan sampai ter-commit (berisi kredensial sesi & database).
- `node_modules` dari Zapo-JS **tidak** di-patch lagi oleh repo ini (tidak ada patch otomatis saat install).

## Lisensi

Lihat [LICENSE](./LICENSE).

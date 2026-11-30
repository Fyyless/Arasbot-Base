import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const targetFiles = [
  path.join(
    __dirname,
    'node_modules/zapo-js/dist/esm/transport/node/builders/message.js'
  ),
  path.join(
    __dirname,
    'node_modules/zapo-js/dist/transport/node/builders/message.js'
  )
]

const MARKER = '/* OVERRIDE_CUSTOM_NODES_PATCH */'

const regex =
  /if\s*\(\s*input\.customNodes\s*\)\s*\{\s*for\s*\(\s*const\s+node\s+of\s+input\.customNodes\s*\)\s*\{\s*content\.push\(\s*node\s*\);\s*\}\s*\}/

const patchReplacement = `${MARKER}
    if (input.customNodes) {
        for (const node of input.customNodes) {
            if (!node || !node.tag) continue;

            const existingIndex = content.findIndex(
                item => item && item.tag === node.tag
            );

            if (existingIndex !== -1) {
                content[existingIndex] = node;
            } else {
                content.push(node);
            }
        }
    }`

let patchedCount = 0
let skippedCount = 0
let missingCount = 0
let failedCount = 0

const results = []

for (const file of targetFiles) {
  const relativePath = path.relative(__dirname, file)

  if (!fs.existsSync(file)) {
    missingCount++
    results.push(`⏭️ Gak ketemu: ${relativePath}`)
    continue
  }

  let content = fs.readFileSync(file, 'utf8')

  if (content.includes(MARKER)) {
    skippedCount++
    results.push(`ℹ️ Udah ter-patch: ${relativePath}`)
    continue
  }

  if (!regex.test(content)) {
    failedCount++
    results.push(
      `⚠️ Pattern gak match: ${relativePath}`
    )
    continue
  }

  content = content.replace(regex, patchReplacement)

  fs.writeFileSync(file, content, 'utf8')

  patchedCount++
  results.push(`✅ Berhasil patch: ${relativePath}`)
}

console.log(`
══════════════════════════════════════
        ZAPO-JS CUSTOM NODES PATCH
══════════════════════════════════════
`)

console.log(results.join('\n'))

console.log(`
══════════════════════════════════════
Total:
  ${patchedCount} patched
  ${skippedCount} sudah ter-patch
  ${missingCount} tidak ditemukan
  ${failedCount} gagal match
══════════════════════════════════════
`)

// PATCH 2 (RVO): zapo-js sengaja melewati placeholder view-once
// (view_once_unavailable_fanout) karena menganggap primary tidak akan mengirim
// ulang. Padahal WhatsApp Web biasa meminta PLACEHOLDER_MESSAGE_RESEND untuk
// view-once. Tanpa patch ini mediaKey tidak pernah sampai ke device bot.
const RVO_MARKER = '/* RVO_PLACEHOLDER_RESEND_PATCH */'
const RVO_TARGETS = [
  path.join(__dirname, 'node_modules/zapo-js/dist/client/coordinators/WaRetryCoordinator.js'),
  path.join(__dirname, 'node_modules/zapo-js/dist/esm/client/coordinators/WaRetryCoordinator.js')
]
const RVO_SKIP_SET = /('bot_unavailable_fanout'\s*,\s*'hosted_unavailable_fanout'\s*,\s*)'view_once_unavailable_fanout'/
const RVO_VIEW_ONCE_BRANCH = /if\s*\(\s*unavailable\.attrs\.type\s*===\s*'view_once'\s*\)\s*\{\s*return\s*'view_once_unavailable_fanout'\s*;\s*\}/

let rvoPatched = 0
let rvoSkipped = 0
let rvoMissing = 0
let rvoFailed = 0

for (const file of RVO_TARGETS) {
  const rel = path.relative(__dirname, file)
  if (!fs.existsSync(file)) {
    rvoMissing++
    console.log(`⏭️ RVO: gak ketemu: ${rel}`)
    continue
  }
  let src = fs.readFileSync(file, 'utf8')
  if (src.includes(RVO_MARKER)) {
    rvoSkipped++
    console.log(`ℹ️ RVO: udah ter-patch: ${rel}`)
    continue
  }
  let changed = false
  if (RVO_SKIP_SET.test(src)) {
    src = src.replace(RVO_SKIP_SET, '$1/* view_once_UNSKIPPED */')
    changed = true
  }
  if (RVO_VIEW_ONCE_BRANCH.test(src)) {
    src = src.replace(RVO_VIEW_ONCE_BRANCH, `/* view_once resend diizinkan */`)
    changed = true
  }
  if (!changed) {
    rvoFailed++
    console.log(`⚠️ RVO: pattern gak match: ${rel}`)
    continue
  }
  src = `${RVO_MARKER}\n${src}`
  fs.writeFileSync(file, src, 'utf8')
  rvoPatched++
  console.log(`✅ RVO: berhasil patch: ${rel}`)
}
console.log(`[RVO PATCH] ${rvoPatched} patched, ${rvoSkipped} sudah, ${rvoMissing} missing, ${rvoFailed} gagal`)

// PATCH 3: zapo default-nya nunggu 120 detik sebelum timeout request
// PLACEHOLDER_MESSAGE_RESEND ke primary. Turunin jadi 8 detik.
const RVO_DIAG_MARKER = '/* RVO_DIAG_PATCH */'
const RVO_TIMEOUT = /const PLACEHOLDER_RESEND_TIMEOUT_MS = 120000;/

let rvoDiagPatched = 0
let rvoDiagSkipped = 0

for (const file of RVO_TARGETS) {
  if (!fs.existsSync(file)) continue
  let src = fs.readFileSync(file, 'utf8')
  if (src.includes(RVO_DIAG_MARKER)) {
    rvoDiagSkipped++
    continue
  }
  if (!RVO_TIMEOUT.test(src)) continue
  src = src.replace(RVO_TIMEOUT, 'const PLACEHOLDER_RESEND_TIMEOUT_MS = 8000;')
  src = `${RVO_DIAG_MARKER}\n${src}`
  fs.writeFileSync(file, src, 'utf8')
  rvoDiagPatched++
}
console.log(`[RVO DIAG PATCH] ${rvoDiagPatched} patched, ${rvoDiagSkipped} sudah`)

// PATCH 5: primary mengindeks pesan grup pakai participant PN (nomor HP),
// sedangkan stanza WA terbaru mengirim participant LID (...@lid). Kalau request
// resend pakai LID, primary nggak nemu pesannya dan diode-kan timeout.
const RVO_PN_MARKER = '/* RVO_PN_PARTICIPANT_PATCH */'
const INCOMING_TARGETS = [
  path.join(__dirname, 'node_modules/zapo-js/dist/esm/message/primitives/incoming.js'),
  path.join(__dirname, 'node_modules/zapo-js/dist/message/primitives/incoming.js')
]
const CTX_PARTICIPANT = /(participant: node\.attrs\.participant,\n\s*recipient: node\.attrs\.recipient,)/
const KEY_PARTICIPANT = /participant: (?:\(0, jid_1\.toUserJid\)|toUserJid)\(context\.participant\)/

let pnPatched = 0
let pnSkipped = 0

for (const file of INCOMING_TARGETS) {
  if (!fs.existsSync(file)) continue
  let src = fs.readFileSync(file, 'utf8')
  if (src.includes(RVO_PN_MARKER)) {
    pnSkipped++
    continue
  }
  if (!CTX_PARTICIPANT.test(src)) continue
  src = src.replace(
    CTX_PARTICIPANT,
    `$1\n            participantAlt: node.attrs.participant_pn ?? node.attrs.participant_lid ?? undefined,`
  )
  src = `${RVO_PN_MARKER}\n${src}`
  fs.writeFileSync(file, src, 'utf8')
  pnPatched++
}

for (const file of RVO_TARGETS) {
  if (!fs.existsSync(file)) continue
  let src = fs.readFileSync(file, 'utf8')
  if (src.includes(RVO_PN_MARKER)) {
    pnSkipped++
    continue
  }
  let changed = false
  if (KEY_PARTICIPANT.test(src)) {
    src = src.replace(
      KEY_PARTICIPANT,
      `participant: String(context.participantAlt && !/@lid$/.test(context.participantAlt) ? context.participantAlt : context.participant).split(':')[0]`
    )
    changed = true
  }
  if (!changed) continue
  src = `${RVO_PN_MARKER}\n${src}`
  fs.writeFileSync(file, src, 'utf8')
  pnPatched++
}
console.log(`[RVO PN PATCH] ${pnPatched} patched, ${pnSkipped} sudah`)

// PATCH 6: PATCH 5 nyasar ke retry receipt (kemunculan pertama). Suntik
// participantAlt ke context requestPlaceholderResend yang sebenarnya.
const RVO_ALT_CTX_MARKER = '/* RVO_ALT_CTX_PATCH */'
const RESEND_CTX = /(const resendRequested = options\.requestPlaceholderResend\?\.\(\{\s*messageNode: node,\s*stanzaId: id,\s*from,\s*participant: node\.attrs\.participant,\s*recipient: node\.attrs\.recipient,)/

let altCtxPatched = 0
let altCtxSkipped = 0
for (const file of INCOMING_TARGETS) {
  if (!fs.existsSync(file)) continue
  let src = fs.readFileSync(file, 'utf8')
  if (src.includes(RVO_ALT_CTX_MARKER)) {
    altCtxSkipped++
    continue
  }
  if (!RESEND_CTX.test(src)) continue
  src = src.replace(
    RESEND_CTX,
    `$1\n            participantAlt: node.attrs.participant_pn ?? node.attrs.participant_lid ?? undefined,`
  )
  src = `${RVO_ALT_CTX_MARKER}\n${src}`
  fs.writeFileSync(file, src, 'utf8')
  altCtxPatched++
}
console.log(`[RVO ALT CTX PATCH] ${altCtxPatched} patched, ${altCtxSkipped} sudah`)

// Bersihkan log runtime RVO RESEND yang mungkin sudah tersuntik ke node_modules.
const RVO_RUNTIME_LOG = /^[ \t]*console\.(?:log|warn)\('\[RVO RESEND\][^\n]*(?:\n|$)/gm
let rvoLogsRemoved = 0
for (const file of RVO_TARGETS) {
  if (!fs.existsSync(file)) continue
  const src = fs.readFileSync(file, 'utf8')
  const next = src.replace(RVO_RUNTIME_LOG, '')
  if (next === src) continue
  fs.writeFileSync(file, next, 'utf8')
  rvoLogsRemoved++
}
console.log(`[RVO LOG CLEAN] ${rvoLogsRemoved} file dibersihkan`)

// PATCH 2 (album -> mediatype "collection") dihapus:
// zapo-js 1.11+ sudah punya WA_ENC_MEDIA_TYPES.COLLECTION dan resolver albumMessage
// secara native, jadi patch lama sudah tidak relevan dan pattern-nya tidak match lagi.
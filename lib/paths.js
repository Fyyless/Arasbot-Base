// lib/paths.js
// Satu sumber kebenaran untuk path penting project.
// Semua modul pakai path ABSOLUT agar tidak bergantung pada cwd saat bot dijalankan.

import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const ROOT_DIR = path.resolve(__dirname, '..')
export const SESSION_DIR = path.join(ROOT_DIR, 'session')
export const SESSION_DB_PATH = path.join(SESSION_DIR, 'session.sqlite')

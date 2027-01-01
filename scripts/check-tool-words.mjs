#!/usr/bin/env node
/**
 * Checks the interface dictionaries of the fitting-room tools.
 * src/data/tool-i18n/source.tsv lists one string per line: key, Chinese, English.
 * src/data/tool-i18n/<code>.txt holds the translations, line for line.
 * Run: node scripts/check-tool-words.mjs [code …]   (no codes: every site language)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src/data/tool-i18n')
const lines = file => fs.readFileSync(file, 'utf8').replace(/\n$/, '').split('\n')
export const source = () => lines(path.join(dir, 'source.tsv')).map(line => { const [key, zh, en] = line.split('\t'); return { key, zh, en } })
export const codes = () => lines(path.join(root, 'src/data/languages.txt')).map(line => line.split('|')[0]).filter(code => !['zh', 'en'].includes(code))
const marks = value => (value.match(/\{\d\}/g) || []).sort().join('')
// Things that must survive translation untouched.
const FIXED = ['A4', '3D', 'SVG', 'JSON', '1:1', '100%', '5 cm', '3–6', '45°', 'Ctrl', ' · ']

export function check(code) {
  const file = path.join(dir, code + '.txt'), problems = [], notes = []
  if (!fs.existsSync(file)) return { problems: ['file is missing'], notes, words: null }
  const keys = source(), rows = lines(file), words = {}
  if (rows.length !== keys.length) problems.push(`${rows.length} lines, expected ${keys.length}`)
  keys.forEach(({ key, en }, i) => {
    const value = rows[i]
    if (value === undefined) return
    const at = `line ${i + 1} (${en.slice(0, 40)})`
    if (!value.trim()) problems.push(`${at}: empty`)
    else if (value !== value.trim()) problems.push(`${at}: leading or trailing space`)
    else if (/[<>&"\\`\t]/.test(value)) problems.push(`${at}: contains one of < > & " \\ \` or a tab`)
    else if (marks(value) !== marks(en)) problems.push(`${at}: placeholders differ from ${marks(en) || 'none'}`)
    else {
      for (const token of FIXED) if (en.includes(token) && !value.includes(token.trim())) notes.push(`${at}: “${token.trim()}” is missing in “${value}”`)
      if (value === en && /[a-z]{4}/.test(en) && !['Tweed', 'Organza', 'Denim'].includes(en)) notes.push(`${at}: same as English`)
      words[key] = value
    }
  })
  return { problems, notes, words }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const wanted = process.argv.slice(2)
  let failed = 0
  for (const code of wanted.length ? wanted : codes()) {
    const { problems, notes } = check(code)
    for (const note of notes) console.log(`${code}: note: ${note}`)
    for (const problem of problems) console.log(`${code}: ERROR: ${problem}`)
    if (problems.length) failed++; else console.log(`${code}: ok (${notes.length} notes)`)
  }
  process.exit(failed ? 1 : 0)
}

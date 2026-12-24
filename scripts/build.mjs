#!/usr/bin/env node
/**
 * Assembles dist/ from src/data, src/client, assets, and HTML template.
 * Run: npm run build
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').trimEnd()

function generateContentJs() {
  const cn = JSON.parse(read('src/data/atlas.json'))
  const enBlock = read('src/data/atlas-en.txt')
  const housesBlock = read('src/data/houses.txt')
  const notesBlock = read('src/data/notes.txt')
  const profilesBlock = read('src/data/profiles.txt')
  return `const cn=${JSON.stringify(cn)}
const en=\`${enBlock}\`.split('\\n').map((s,i)=>{let a=s.split('|');return [...a.slice(0,9),cn[i][9],a[9],cn[i][11]]})
const houses=\`${housesBlock.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$')}\`.split('\\n').map(r=>r.split('|'))
const notes=\`${notesBlock.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$')}\`.split('\\n').map(s=>s.split('|'))
const profiles=\`${profilesBlock.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$')}\`.split('\\n').map(r=>r.split('|'))
`
}

function generateLanguagesJs() {
  const block = read('src/data/languages.txt')
  const escaped = block.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$')
  return `const languages=\`${escaped}\`.split('\\n').map(row=>row.split('|'))
`
}

function generateTechnicalJs() {
  const body = read('src/data/technical.fragment.js')
  return `// Generated from src/data/technical.fragment.js — edit source and run npm run build.\n${body}\n`
}

function copyDir(srcDir, destDir, filter = () => true) {
  fs.mkdirSync(destDir, { recursive: true })
  for (const name of fs.readdirSync(srcDir)) {
    if (!filter(name)) continue
    fs.copyFileSync(path.join(srcDir, name), path.join(destDir, name))
  }
}

fs.mkdirSync(dist, { recursive: true })

fs.writeFileSync(path.join(dist, 'content.js'), generateContentJs())
fs.writeFileSync(path.join(dist, 'languages.js'), generateLanguagesJs())
fs.writeFileSync(path.join(dist, 'technical.js'), generateTechnicalJs())

copyDir(path.join(root, 'src/client'), dist)
copyDir(path.join(root, 'assets/images'), dist, (n) => n.endsWith('.png'))

const html = read('src/template.html')
for (const page of ['index', 'shapes', 'houses', 'notes', 'studio']) {
  fs.writeFileSync(path.join(dist, `${page}.html`), html)
}

fs.writeFileSync(path.join(dist, '.nojekyll'), '')
console.log('Built dist/ from src/')
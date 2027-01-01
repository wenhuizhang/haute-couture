// Interface words of the fitting-room tools (photo measuring and 3D fitting).
// Chinese and English are written in place; the other site languages come
// from a small same-origin script per language, built from
// src/data/tool-i18n/. Nothing is requested from a translation service.
const runtime = () => globalThis.FormStyleRuntime || {}
export const language = () => runtime().lang || document.documentElement.lang || 'zh'

let words = null, loading = null

// `key` is the dictionary entry; it differs from `en` only where one English
// word has two meanings (the front of a garment, the view from the front).
export function text(zh, en, key = en) {
  const lang = language()
  if (lang.startsWith('zh')) return zh
  if (lang === 'en') return en
  return (words && words[key]) || en
}

// fill('{0} of {1}', 2, 6) → '2 of 6'
export const fill = (template, ...values) => template.replace(/\{(\d)\}/g, (_, i) => values[i])

export function loadWords() {
  loading ||= new Promise(resolve => {
    const lang = language()
    if (lang.startsWith('zh') || lang === 'en' || !/^[a-z]{2,3}$/.test(lang)) { resolve(); return }
    // The page's policy allows scripts from this site only, and no fetch to it.
    const script = document.createElement('script')
    script.src = `tool-i18n/${lang}.js?v=${TOOL_WORDS_VERSION}`
    script.onload = () => { words = globalThis.ToolWords?.[lang] || null; resolve() }
    script.onerror = () => resolve()
    document.head.append(script)
  })
  return loading
}

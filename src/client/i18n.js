const Ls = new Map(languages.map(r => [r[0], r]))
const pref = () => { try { return localStorage.getItem('atelier.language') } catch { return '' } }
const requestLang = new URLSearchParams(location.search).get('lang') || pref()
const lang = Ls.has(requestLang) ? requestLang : 'zh', L = Ls.get(lang), extra = L.length > 2
const tech = technical[lang]?.split('|')
const look = looks[lang]?.split('|')
const getWord = (key, def) => tech?.[key] || def
const hasRTL = ['ug', 'ar', 'he', 'fa', 'ur'].includes(lang)
document.documentElement.dir = hasRTL ? 'rtl' : 'ltr'
function setupLanguages() {
    const host = $('header')
    host.insertAdjacentHTML('beforeend', '<div class="lang-wrap"><button type="button" id="lang" aria-haspopup="listbox" aria-expanded="false" aria-controls="lang-panel" aria-label="Language / 语言">◎　' + L[1] + ' ▾</button><div id="lang-panel" class="lang-panel" hidden><div class="lang-head"><span class="lang-title">' + (lang === 'zh' ? '语言' : 'Languages') + '</span><span id="lang-meta" class="lang-meta" aria-live="polite"></span><button type="button" id="lang-close" aria-label="Close">×</button></div><label class="search-field lang-search"><span class="visually-hidden">Search languages</span><input type="search" id="query" placeholder="' + (lang === 'zh' ? '搜索语言…' : 'Search languages…') + '" aria-label="Search languages" autocomplete="off" spellcheck="false"></label><div id="options" role="listbox" aria-label="Languages"></div></div></div>')
    const panel = $('#lang-panel'), search = $('#query'), btn = $('#lang')
    const backdrop = document.createElement('div')
    backdrop.className = 'lang-backdrop'
    backdrop.hidden = true
    document.body.append(backdrop)
    const norm = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const langs = languages.map(([code, name]) => {
        let alias = { ug: '新疆 维吾尔语 維吾爾語 uyghur uighur xinjiang', yue: '粤语 廣東話 广东话 cantonese', zh: '中文 普通话 Mandarin', ko: '韩语 韩国语', ja: '日语 日本語', ru: '俄语', fr: '法语' }[code] || ''
        try { for (let region of new Set(['zh', 'en', lang])) alias += ' ' + new Intl.DisplayNames(region, { type: 'language' }).of(code) } catch { }
        return { code, name, keys: norm(code + ' ' + name + ' ' + alias) }
    })
    const closePanel = () => { panel.hidden = true; backdrop.hidden = true; btn.setAttribute('aria-expanded', 'false') }
    function list() {
        const q = norm(search.value.trim()), box = $('#options'), meta = $('#lang-meta'); box.replaceChildren()
        let shown = 0
        for (let { code, name, keys } of langs) {
            if (q && !keys.includes(q)) continue
            shown++
            let el = document.createElement('button'); el.type = 'button'; el.role = 'option'; el.lang = code
            el.className = code === lang ? 'on' : ''; el.setAttribute('aria-selected', code === lang ? 'true' : 'false')
            el.innerHTML = '<span class="lang-name"><bdi>' + name + '</bdi></span><span class="lang-code">' + code + '</span>'
            el.onclick = () => changeLanguage(code); box.append(el)
        }
        if (meta) meta.textContent = shown + ' / ' + languages.length
        if (!shown) { let p = document.createElement('p'); p.className = 'lang-empty'; p.textContent = lang === 'zh' ? '无匹配语言' : 'No matches'; box.append(p) }
    }
    const openPanel = () => { search.value = ''; list(); panel.hidden = false; backdrop.hidden = false; btn.setAttribute('aria-expanded', 'true'); search.focus() }
    btn.onclick = e => { e.stopPropagation(); panel.hidden ? openPanel() : closePanel() }
    $('#lang-close').onclick = e => { e.preventDefault(); e.stopPropagation(); closePanel() }
    backdrop.onclick = () => closePanel()
    search.oninput = list
    search.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) $('#options button[role=option]')?.click(); if (e.key === 'Escape') closePanel() }
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) closePanel() })
}
function changeLanguage(code) {
    const panel = $('#lang-panel'); if (!Ls.has(code) || code === lang) { if (panel) panel.hidden = true; return }
    try { localStorage.setItem('atelier.language', code) } catch { }
    if (page === 1) try { sessionStorage.setItem('settings', JSON.stringify({ values: [...document.querySelectorAll('input[type=number]')].map(n => n.value), i: $('#shape').value, cut: $('#cut').selectedIndex })) } catch { }
    if (page === 6) { const s = [...document.querySelectorAll('.compare-select')]; params.set('pair', s.map(x => x.value).join(',')); params.set('n', s.length) }
    params.set('lang', code); location.search = params
}
function vocab() {
    if (!extra) return {}
    const labels = {
        'Home': L[2], 'Fitting room': L[6], 'The fitting room': L[7], 'Buy for fit, not price.': L[8],
        'Body shapes': L[3], 'Pattern': L[5], 'Fabrics': L[30], 'Color': L[35], 'Houses': L[4],
        'Fabrics & materials': L[30], 'Color atelier': L[35],
        'Design from the body': L[7], 'Measurements, shape, pattern, texture and color in one digital atelier.': L[8],
        'Use 3–6 front, side and back photos, measured height and A4 calibration to create an approximate 3D body, estimated measurements, design advice and base patterns in your browser.': L[33],
        'Enter fitting room': L[9],
        'Bespoke   /   Buy for fit, not price.': L[7] + ' · ' + L[8], 'Start a fitting': L[9], 'Compare 20 houses': L[4] + ' · 20',
        'Read a silhouette from shoulder to hem. Check your proportions with a front view, then draft a skirt from your measurements.': getWord(0, L[3] + ' → ' + L[29] + ' → ' + L[31]),
        'Eight silhouettes, eight fitting questions': '08 / ' + L[3], 'House codes': L[4], 'Directory': L[4] + ' · 20', 'Pattern notebook': L[5],
        'Choose photo': L[18], 'Try sample': L[19], 'Clear': L[20], 'Waist': L[21], 'Hip': L[22], 'Length': L[23], 'Pull-on ease': L[24], 'Fabric width': L[25],
        'Half circle · moderate': L[26] + ' · 180°', 'Full circle · sweeping': L[27] + ' · 360°', 'Download full-scale SVG': L[28] + ' SVG 1:1',
        'Draft with this profile': L[29] + ' · ' + L[6], 'Chinese poster': L[28] + ' PNG (中文)', 'Original posters in Chinese': L[28] + ' · PNG (中文)',
        'Elastic-waist skirt draft': L[29] + ' · ' + L[26] + ' / ' + L[27], 'Front silhouette': L[3], 'Profile & adjustment': L[3] + ' · ' + L[29], 'Full fit card': L[31],
        'Measure': getWord(9, L[32] + ' / ' + L[21] + ' / ' + L[22]), 'Pattern change': L[29], 'On the body': getWord(10, L[3]), 'Textiles': L[30], 'Fit test': L[31],
        'Shoulder / waist / hip　': [L[32], L[21], L[22]].join(' / ') + '　', 'Photo analysis stays in this browser. Skip it to enter measurements directly. Changing language clears the photo.': L[33],
        'Compare two houses. Designers span different eras. Palettes, audiences and ratings are editorial readings.': getWord(17, L[4] + '　01 ⇄ 02'),
        'Inner / outer radius': getWord(22, 'r / R'), 'Opening / hem': getWord(23, '2θr / 2θR'),
        'Shoulders': L[32], 'Photo measuring & patterns': L[3] + ' · ' + L[29], '3D virtual fitting': '3D · ' + L[31], 'Tools': L[6],
        'Each panel': L[29] + ' × 2', 'Methods & sources': L[5] + ' · ISO 8559-1'
    }
    if (tech) {
        for (let [j, k] of ['Curves', 'Authority', 'Sensuality', 'Experiment', 'Restraint', 'Everyday wear'].entries()) labels[k] = tech[11 + j]
    }
    return labels
}
const words = vocab()
function tr(a, b) {
    if (lang === 'zh') return a
    if (!extra) return b
    if (Array.isArray(b)) return b.map(s => tr('', s))
    if (book && b.startsWith('Fold for a 4 cm')) return book[31]; if (words[b]) return words[b]
    for (const [i, t] of ['Stand centred', 'Drag the endpoints', 'Replace sample', 'Cut two identical'].entries()) if (b.startsWith(t)) return getWord(18 + i, b)
    return b
}
function translatedAtlas() {
    if (!extra) return lang === 'zh' ? cn : en
    return en.map((r, i) => {
        let a = r.slice(); a[0] = L[10 + i]; a[2] = getWord(i + 1, L[29] + ' 0' + (i + 1)); if (tech) { a[5] = tech[24 + i]; a[1] = a[2]; a[3] = a[0]; a[4] = look[i * 4]; a[6] = look[i * 4 + 1]; a[7] = look[i * 4 + 2]; a[8] = look[i * 4 + 3]; a[10] = a[11].split(" ").map(c => "#" + c).join(" · ") } return a
    })
}
const book = booklet[lang]?.split('|')
if (book) {
    notes.forEach((r, i) => { r[1] = book[i * 2]; r[3] = book[i * 2 + 1] })
    Object.assign(words, {
        'One body, six jackets': book[18], Bust: book[19], 'Back length': book[20], Style: book[21], 'Shoulder extension': book[22], Pad: book[23],
        'Bust ease': book[19] + ' · ' + L[24], 'Waist ease': L[21] + ' · ' + L[24],
        'Bust / waist / hip 88 / 68 / 94 cm. Teaching simulation, not proprietary patterns.': [book[19], L[21], L[22]].join(' / ') + ' 88 / 68 / 94 cm. ' + book[24],
        'Grey dashes mark reference lines. Red shows an adjustment. Dimensions are examples and profiles can overlap.': book[25],
        'Mark body landmarks before drawing seams.': book[1],
        'Estimate only. Check all three lines.': book[27], 'Unclear outline. Try a new photo or select manually.': book[28],
        'Check measurements and allowed ranges.': book[29], 'Too wide across the bolt. Split panels or use wider cloth.': book[30],
        'Panel × 2 · no allowances': book[32] + ' × 2', 'Band': book[33],
        'How does it work?': L[3] + ' · %', 'Choose a front-facing JPG, PNG or WebP under 20 MB.': 'JPG / PNG / WebP < 20 MB'
    })
}
// Only fixed editorial strings are eligible for the optional translation service.
// Never collect document text, photos, measurements, user input or URLs.
const moreText = [["Bespoke   /   Buy for fit, not price.", "Buy for fit, not price.", "Read a silhouette from shoulder to hem. Check your proportions with a front view, then draft a skirt from your measurements.", "Eight silhouettes, eight fitting questions", "Grey dashes mark reference lines. Red shows an adjustment. Dimensions are examples and profiles can overlap.", "Draft with this profile", "Compare two houses. Designers span different eras. Palettes, audiences and ratings are editorial readings.", "Mark body landmarks before drawing seams.", "One body, six jackets", "Bust / waist / hip 88 / 68 / 94 cm. Teaching simulation, not proprietary patterns."], ["Photo analysis stays in this browser. Skip it to enter measurements directly. Changing language clears the photo.", "Stand centred, head to toe, arms slightly apart. Use fitted clothes and a plain contrasting background.", "Drag the endpoints to correct shoulder, waist and hip lines. Widths are not girths. Clothing, arms and perspective affect results.", "Background contrast estimates widths. Waist at least 95% of the wider end suggests apple. Otherwise over 9% shoulder/hip imbalance suggests broad shoulders or pear. For the rest, waist below 78% of the narrower end suggests hourglass, otherwise straight. Styling heuristics only. Choose stature or fullness manually.", "Profile & adjustment", "Elastic-waist skirt draft", "Replace sample values with tape measurements. Length starts below the waistband.", "Half circle · moderate", "Full circle · sweeping", "Cut two identical panels and a separate waistband. Print at 100% and verify the 5 cm square. Add 1 cm at side and waist seams and 1.5 cm at hem. Test a muslin first.", "Shoulder / waist / hip　", "Unclear outline. Try a new photo or select manually.", "Estimate only. Check all three lines.", "Choose a front-facing JPG, PNG or WebP under 20 MB.", "Check measurements and allowed ranges.", "Panel × 2 · no allowances", "Inner / outer radius", "Too wide across the bolt. Split panels or use wider cloth.", "Download full-scale SVG"]]
const fixed = new Set([...moreText.flat(), ...en.flatMap(r => r.slice(1, 9).concat(r[10])), ...houses.flatMap(r => [r[3], r[5]]), ...profiles.map(r => r[1]), ...notes.flatMap(r => [r[1], r[3]])])
const exactTranslations = new Map()
// English editorial copy of the fabric and colour pages, registered by app.js.
const pageText = []
function localizeDetails() {
    // The fitting room (page 1) has its own local dictionary for every language.
    if (!extra || !page || page === 1 || (look && page === 2)) return
    const ownText = [4, 5].includes(page)
    pageText.forEach(t => fixed.add(t))
    let originals = [...fixed].filter(v => /^[\x20-\x7E‘’“”éêèàçôöüî—–·]+$/.test(v) || /[a-zA-Z]{4}/.test(v))
    if (book) originals = originals.filter(v => !notes.some(n => n.includes(v)))
    const originalNodes = new WeakMap()
    function walk() {
        const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
        let node
        while (node = w.nextNode()) {
            if (node.parentElement.closest('svg,select,button,canvas,script,style')) continue
            const text = originalNodes.get(node) ?? node.data
            let next = text
            for (const [src, result] of exactTranslations) if (next.includes(src)) next = next.replaceAll(src, () => result)
            if (next !== node.data) { originalNodes.set(node, text); node.data = next }
        }
    }
    let bar = document.createElement('details'); bar.className = 'translate'
    bar.innerHTML = '<summary>' + L[34] + ' · EN → ' + L[1] + '</summary><p dir="auto">Google Translate · English editorial text only. No photos, measurements or personal fields. Machine translations may vary.</p><button id="online">' + L[34] + ' · Google</button><span role="status"></span>'
    main.before(bar)
    const state = bar.querySelector('span'), button = bar.querySelector('button')
    const key = 'form.translations.v2.' + lang
    try { for (let [k, v] of JSON.parse(localStorage.getItem(key) || '[]')) if (fixed.has(k) && typeof v === 'string') exactTranslations.set(k, v) } catch { }
    const watch = new MutationObserver(walk)
    watch.observe(main, { childList: true, subtree: true })
    walk()
    function relevant() {
        if (ownText) return [...new Set(pageText.filter(t => originals.includes(t) && !exactTranslations.has(t)))]
        let input = page === 6 ? houses.flatMap((h, i) => [h[3], h[5], profiles[i][1]]) : page === 3 ? (book ? [] : notes.flatMap(n => [n[1], n[3]])) : page === 2 ? en[id] : en.flat()
        if (!book) input = input.concat(moreText[page === 1 ? 1 : 0]); return [...new Set(input.filter(t => originals.includes(t) && !exactTranslations.has(t)))]
    }
    if (!relevant().length) bar.hidden = true
    button.onclick = async () => {
        button.disabled = true
        let pending = relevant(), total = pending.length
        try {
            while (pending.length) {
                let group = []
                while (pending.length && group.join('\n').length + pending[0].length < 950) group.push(pending.shift())
                if (!group.length) throw Error()
                const url = new URL('https://translate.googleapis.com/translate_a/single')
                url.search = new URLSearchParams({ client: 'gtx', sl: 'en', tl: lang === 'fil' ? 'tl' : lang, dt: 't', q: group.join('\n') })
                const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000) })
                if (!res.ok) throw Error()
                let lines = (await res.json())[0].map(x => x[0]).join('').trim().split(/\r?\n/)
                if (lines.length !== group.length || lines.some(v => !v.trim())) throw Error()
                group.forEach((v, i) => exactTranslations.set(v, lines[i].trim()))
                state.textContent = (total - pending.length) + ' / ' + total
                walk()
                try { localStorage.setItem(key, JSON.stringify([...exactTranslations])) } catch { }
            }
            bar.hidden = true
        } catch { state.textContent = '⚠ English · ↻'; button.disabled = false }
    }
}

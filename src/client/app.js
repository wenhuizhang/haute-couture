const $ = s => document.querySelector(s), main = $('main'), params = new URLSearchParams(location.search)
let E = lang !== 'zh', T = tr, D = translatedAtlas()
globalThis.FormStyleRuntime = { lang, T, D }
const pages = ['index', 'studio', 'shapes', 'notes', 'textures', 'colors', 'houses']
const names = T(
    ['首页', '试衣工作间', '身型', '制版', '布料材质', '颜色', '品牌比较'],
    ['Home', 'Fitting room', 'Body shapes', 'Pattern', 'Fabrics', 'Color', 'Houses']
)
const page = Math.max(0, pages.indexOf(location.pathname.split('/').pop().split('.')[0]))
document.body.dataset.page = pages[page]
function url(p, i = '') { return pages[p] + '.html?lang=' + lang + (i !== '' ? '&i=' + i : '') }
// One figure. Its sprite holds 8 views, 45° apart; spin.js steps through them.
function person(i) { return '<div class="person" role="img" aria-label="' + D[i][0] + '" style="background-image:url(turn-' + i + '.webp)"></div>' }
function swatches(s) { return '<div class="sw">' + s.split(' ').map(c => '<i style="background:#' + c + '"></i><small>#' + c + '</small>').join('') + '</div>' }
function grid() { return '<div class="grid">' + D.map((r, i) => '<a href="' + url(2, i) + '">' + person(i) + '<b>0' + (i + 1) + '　' + r[0] + ' ↗</b><p>' + r[2] + '</p></a>').join('') + '</div>' }
function title(k, h, p) { return '<small>' + k + '</small><h1>' + h + '</h1><p>' + p + '</p>' }
// Editorial copy on the fabric and colour pages. Strings without a local
// dictionary entry are registered for the optional "translate details" bar.
function P(zh, en) { const shown = T(zh, en); if (extra && shown === en) pageText.push(en); return shown }
let id = Number(params.get('i')); if (!D[id]) id = 0
document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : lang; document.title = (page ? names[page] + ' — ' : '') + 'Haute Couture'
$('header').innerHTML = '<a class="logo" href="' + url(0) + '">Haute Couture</a><nav>' + names.slice(1).map((n, i) => '<a class="' + (i + 1 === page ? 'on' : '') + '" href="' + url(i + 1) + '">' + n + '</a>').join('') + '</nav>'
setupLanguages()
$('footer').innerHTML = 'Haute Couture　　 ' + T('私人订制　·　只买对的，不买贵的', 'Bespoke   /   Buy for fit, not price.') + '　　<a href="' + url(3) + '">' + T('方法与来源', 'Methods & sources') + ' ↗</a>'
if (!page) {
    const manifesto = [
        ['01', T('拍照量体', 'Photo measure'), T('照片留在本机，生成可编辑尺寸。', 'Photos stay local; measurements stay editable.')],
        ['02', T('纸样生成', 'Pattern draft'), T('从身型出发，而不是从尺码表出发。', 'Draft from the body, not from a size chart.')],
        ['03', T('3D 试衣', '3D fitting'), T('层叠、领驳、颜色和步态在同一个场景里看。', 'Layers, lapels, colour and walking live in one scene.')]
    ]
    main.innerHTML = '<section class="hero"><div>' + title('N° 01　 /　 ATELIER DE COUPE', T('从身体开始设计', 'Design from the body'), T('量体、身型、制版、材质与颜色，在同一间数字工作室完成。', 'Measurements, shape, pattern, texture and color in one digital atelier.')) + '<p>' + T('用 3–6 张正侧背照片、实测身高和 A4 标定，在浏览器内生成近似 3D、估算尺寸、设计建议和基础纸样。', 'Use 3–6 front, side and back photos, measured height and A4 calibration to create an approximate 3D body, estimated measurements, design advice and base patterns in your browser.') + '</p><div class="hero-actions"><a class="cta" href="' + url(1) + '">' + T('进入试衣工作间', 'Enter fitting room') + '　↗</a><a href="' + url(5) + '">' + names[5] + ' 3D' + ' →</a><a href="' + url(6) + '">' + T('对比 20 个品牌', 'Compare 20 houses') + ' →</a></div></div><div class="trio">' + [0, 3, 6].map(person).join('') + '<div class="runway-label"><b>3D</b><span>' + names[1] + '</span></div></div></section><section class="atelier-manifesto">' + manifesto.map(([no, head, copy]) => '<article><small>' + no + '</small><h3>' + head + '</h3><p>' + copy + '</p></article>').join('') + '</section><section class="atelier-path">' + names.slice(1).map((name, i) => '<a href="' + url(i + 1) + '"><small>0' + (i + 1) + '</small><b>' + name + '</b><span>↗</span></a>').join('') + '</section><h2>' + T('八种身形，八个制版问题', 'Eight silhouettes, eight fitting questions') + '</h2>' + grid()
}
if (page === 2) {
    let a = D[id]; main.innerHTML = title('01 — 08  /  FIT ATLAS', a[0], a[1]) + '<div class="tabs">' + D.map((r, i) => '<a class="' + (i === id ? 'on' : '') + '" href="' + url(2, i) + '">' + r[0] + '</a>').join('') + '</div><section class="split"><div class="art">' + person(id) + fig(id) + '</div><article><small>' + a[3] + '　/　' + a[2] + '</small>' + T(['量体观察', '纸样调整', '上身效果', '面料性能', '试穿检查'], ['Measure', 'Pattern change', 'On the body', 'Textiles', 'Fit test']).map((t, i) => '<p><b>' + t + '</b>　' + a[i + 4] + '</p>').join('') + '<p>' + a[9] + ' · ' + a[10] + '</p>' + swatches(a[11]) + '<p>' + T('灰虚线为基准，红线示意调整。数值为例，身形可以重叠。', 'Grey dashes mark reference lines. Red shows an adjustment. Dimensions are examples and profiles can overlap.') + '</p><a class="cta" href="' + url(1, id) + '">' + T('用此身形制版', 'Draft with this profile') + ' →</a>　<a href="0' + (id < 4 ? id + 1 : id + 2) + '.png" download>' + T('下载中文海报', 'Chinese poster') + ' ↓</a></article></section>'
}
if (page === 6) {
    const dims = T(['曲线', '权威', '性感', '前卫', '低调', '日常'], ['Curves', 'Authority', 'Sensuality', 'Experiment', 'Restraint', 'Everyday wear'])
    const rowLabels = T(['廓形代码', '穿着场景', '品牌故事'], ['Silhouette code', 'Occasion', 'House note'])
    const houseOpts = houses.map((h, j) => '<option value="' + j + '">' + h[0] + '</option>').join('')
    const minN = 1, maxN = 5
    const parseIndices = raw => {
        if (!raw) return null
        const out = []
        for (const x of raw.split(',')) {
            const j = +x
            if (!houses[j] || out.includes(j)) continue
            out.push(j)
        }
        return out.length ? out : null
    }
    const fillCount = (list, n) => {
        const ix = list.slice(0, n)
        while (ix.length < n) {
            let j = 0
            while (ix.includes(j)) j++
            ix.push(j)
        }
        return ix
    }
    let count = Math.min(maxN, Math.max(minN, +(params.get('n') || 0) || parseIndices(params.get('pair'))?.length || 2))
    let indices = fillCount(parseIndices(params.get('pair')) || [0, 1], count)
    main.innerHTML = title('20  /  DESIGN CODES', T('品牌比较', 'House codes'), T('可同时比较 1–5 家。设计师代表不同历史时期；色号、场景与评分为编辑解读，非官方数据。', 'Compare one to five houses. Designers span different eras. Palettes, audiences and ratings are editorial readings.')) +
        '<section class="house-compare"><div class="compare-head"><div class="compare-count" role="group" aria-label="' + T('对照数量', 'Compare count') + '">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-n="' + n + '"' + (n === count ? ' class="on"' : '') + '>' + n + '</button>').join('') + '<span>' + T('家', 'houses') + '</span></div>' +
        '<label class="compare-toolbar search-field"><span class="visually-hidden">' + T('搜索品牌', 'Search houses') + '</span><input type="search" id="house-q" placeholder="' + T('搜索品牌…', 'Search houses…') + '" aria-label="' + T('搜索品牌', 'Search houses') + '" autocomplete="off" spellcheck="false"></label></div>' +
        '<p class="compare-hint">' + T('点选下方胶囊加入或移除对照；上方下拉可单独替换某一栏。', 'Tap a pill to add or remove a house. Use the dropdowns to swap one column.') + '</p>' +
        '<div class="compare-pills">' + houses.map((h, j) => '<button type="button" data-j="' + j + '">' + h[0] + '</button>').join('') + '</div>' +
        '<div class="compare-matrix" id="compare-matrix"><div class="compare-matrix-inner"><div class="compare-stage" id="compare-stage"></div>' +
        '<div class="compare-table-wrap"><table class="compare-table" id="compare-table"></table></div></div></div></section>' +
        '<h2>' + T('全部品牌', 'Directory') + '</h2><div class="house-dir catalog" id="house-dir">' + houses.map((h, j) => '<article data-name="' + h[0].toLowerCase() + '"><h3>' + h[0] + '</h3>' + (look ? '<b>' + look[32 + j] + '</b><br>' : '') + h[2 + Number(E)] + '<p>' + h[4 + Number(E)] + '</p>' + swatches(h[6]) + '</article>').join('') + '</div>'
    const barCell = v => {
        const score = Math.min(10, Math.max(0, v))
        return '<div class="bar-in-cell" aria-label="' + score + ' / 10"><div class="bar-track"><div class="bar-fill" style="width:' + score * 10 + '%"></div></div><span>' + score + '</span></div>'
    }
    const paintCard = (slot, j) => {
        const h = houses[j]
        slot.querySelector('.compare-card').innerHTML = '<h2>' + h[0] + '</h2>' + (look ? '<p class="compare-tag">' + look[32 + j] + '</p>' : '') + '<p class="compare-designers"><small>' + h[1] + '</small></p>' + swatches(h[6])
    }
    const renderStage = () => {
        const stage = $('#compare-stage')
        const matrix = $('#compare-matrix'), inner = matrix.querySelector('.compare-matrix-inner')
        matrix.dataset.cols = count
        inner.style.setProperty('--compare-cols', count)
        inner.style.minWidth = count > 2 ? (8 + count * 12) + 'rem' : '100%'
        stage.innerHTML = '<div class="compare-axis">' + T('维度', 'Dimension') + '</div>' + indices.map((j, i) => '<div class="compare-slot"><label>' + T('品牌', 'House') + ' ' + (i + 1) + '</label><select class="compare-select" aria-label="House ' + (i + 1) + '">' + houseOpts + '</select><div class="compare-card"></div></div>').join('')
        stage.querySelectorAll('.compare-select').forEach((sel, i) => {
            sel.value = indices[i]
            sel.onchange = () => {
                const previous = indices[i], next = +sel.value, duplicate = indices.indexOf(next)
                if (duplicate >= 0 && duplicate !== i) indices[duplicate] = previous
                indices[i] = next
                sync()
            }
        })
        stage.querySelectorAll('.compare-slot').forEach((slot, i) => paintCard(slot, indices[i]))
    }
    const renderTable = () => {
        const columns = '<colgroup><col class="dimension-col">' + indices.map(() => '<col class="house-col">').join('') + '</colgroup>'
        const head = '<thead><tr><th scope="col">' + T('维度', 'Dimension') + '</th>' + indices.map(j => '<th scope="col">' + houses[j][0] + '</th>').join('') + '</tr></thead>'
        const summaryRows = [[rowLabels[0], j => houses[j][2 + Number(E)]], [rowLabels[1], j => houses[j][4 + Number(E)]], [rowLabels[2], j => profiles[j][+E]]].map(([label, pick]) =>
            '<tr class="compare-text-row"><th scope="row">' + label + '</th>' + indices.map(j => '<td>' + pick(j) + '</td>').join('') + '</tr>').join('')
        const scoreRows = dims.map((label, di) =>
            '<tr class="compare-score-row"><th scope="row">' + label + '</th>' + indices.map(j => '<td>' + barCell(parseInt(houses[j][7][di], 16)) + '</td>').join('') + '</tr>').join('')
        const span = indices.length + 1
        const body = '<tr class="compare-section"><th colspan="' + span + '">' + T('编辑摘要', 'Editorial profile') + '</th></tr>' + summaryRows +
            '<tr class="compare-section"><th colspan="' + span + '">' + T('编辑评分 · 0–10', 'Editorial scores · 0–10') + '</th></tr>' + scoreRows
        $('#compare-table').innerHTML = columns + head + '<tbody>' + body + '</tbody>'
    }
    const updatePills = () => document.querySelectorAll('.compare-pills button').forEach(btn => {
        const on = indices.includes(+btn.dataset.j)
        btn.classList.toggle('on', on)
        btn.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
    const sync = (push = true) => {
        indices = fillCount(indices, count)
        renderStage()
        renderTable()
        updatePills()
        if (push) {
            params.set('pair', indices.join(','))
            params.set('n', count)
            history.replaceState(null, '', location.pathname + '?' + params)
        }
    }
    document.querySelectorAll('.compare-count button').forEach(btn => {
        btn.onclick = () => {
            count = +btn.dataset.n
            document.querySelectorAll('.compare-count button').forEach(b => b.classList.toggle('on', b === btn))
            indices = fillCount(indices, count)
            sync()
        }
    })
    document.querySelectorAll('.compare-pills button').forEach(btn => {
        btn.onclick = () => {
            const j = +btn.dataset.j, at = indices.indexOf(j)
            if (at >= 0) {
                if (count <= minN) return
                indices.splice(at, 1)
                count--
                document.querySelectorAll('.compare-count button').forEach(b => b.classList.toggle('on', +b.dataset.n === count))
            } else {
                if (indices.length >= count && count < maxN) {
                    count++
                    document.querySelectorAll('.compare-count button').forEach(b => b.classList.toggle('on', +b.dataset.n === count))
                }
                if (indices.length < count) indices.push(j)
                else indices[count - 1] = j
            }
            sync()
        }
    })
    $('#house-q').oninput = e => {
        const q = e.target.value.trim().toLowerCase()
        document.querySelectorAll('#house-dir article').forEach(el => { el.hidden = q && !el.dataset.name.includes(q) })
    }
    sync(false)
}
if (page === 3) {
    main.innerHTML = title('02  /  PATTERN ENGINEERING', T('制版笔记', 'Pattern notebook'), T('先标人体基准线，后定衣服结构。', 'Mark body landmarks before drawing seams.')) + '<div class="catalog">' + notes.map(r => '<article><h3>' + r[+E] + '</h3>' + r[2 + Number(E)] + '</article>').join('') + '</div><h2>' + T('同一人体，六件西装', 'One body, six jackets') + '</h2><p>' + T('胸／腰／臀 88／68／94 cm。教学实验，非品牌原版。', 'Bust / waist / hip 88 / 68 / 94 cm. Teaching simulation, not proprietary patterns.') + '</p><div style="overflow:auto"><table>' + [T(['风格', '胸围', '腰围', '单肩延伸', '肩垫厚', '后中长', '胸松量', '腰松量'], ['Style', 'Bust', 'Waist', 'Shoulder extension', 'Pad', 'Back length', 'Bust ease', 'Waist ease']), ...['Chanel 98 92 0.5 0.5 52 10 24', 'Dior 94 73 0 0.5 60 6 5', 'Armani 104 96 1 0 72 16 28', 'Saint-Laurent 98 78 3 1.5 76 10 10', 'McQueen 94 72 4 2 66 6 4', 'Balenciaga 124 120 9 2.5 85 36 52'].map(l => l.split(' '))].map(r => '<tr><td>' + r.join('</td><td>') + '</td></tr>').join('') + '</table></div><h2>' + T('方法与来源', 'Methods & sources') + '</h2><p>' + T('多视图工具以实测身高和 A4 纸建立尺度，融合正面宽度与侧面深度，并用椭圆截面估算围度。MediaPipe 只用于姿势质检；3D 为参数化近似人体。照片和推理均留在浏览器内。估算值不可替代专业量体。', 'The multi-view tool establishes scale from measured height and A4 paper, combines front width with side depth, and estimates girths from elliptical sections. MediaPipe is used only for pose quality; the 3D body is parametric and approximate. Photos and inference remain in the browser. Estimates do not replace professional measurement.') + '</p><p><a href="https://www.iso.org/standard/61686.html">ISO 8559-1 · Anthropometry ↗</a>　<a href="https://developers.google.com/mediapipe/solutions/vision/pose_landmarker">MediaPipe · Pose Landmarker ↗</a>　<a href="https://freesewing.dev/">FreeSewing · Parametric patterns ↗</a>　<a href="https://www.cashmerette.com/pages/full-bust-adjustment">Cashmerette · FBA ↗</a></p><h2>' + T('中文海报原图', 'Original posters in Chinese') + '</h2><div class="catalog">' + Array.from({ length: 9 }, (_, i) => '<figure class="poster"><img loading="lazy" width="100%" alt="Poster ' + (i + 1) + '" src="0' + (i + 1) + '.png"><a href="0' + (i + 1) + '.png" download>' + T('下载中文海报', 'Chinese poster') + ' ↓</a></figure>').join('') + '</div>'
}
if (page === 4) {
    const textiles = [
        ['silk', '01', P('真丝缎', 'Silk satin'), P('高光泽 · 高垂坠', 'High lustre · Fluid drape'), P('表面光滑、悬垂性强，适合斜裁礼服和垂褶设计。针孔、水痕较明显，裁剪时需使用细针。', 'A smooth, fluid fabric for bias-cut gowns and draped designs. Needle marks and water spots show easily, so use a fine needle.'), 'light'],
        ['wool', '02', P('精纺羊毛', 'Worsted wool'), P('挺括 · 回弹性好', 'Crisp · Resilient'), P('纱线细密、表面平整，蒸汽整烫后容易塑形，常用于西装、裤装和结构型连衣裙。', 'Finely spun with a smooth face. It responds well to steam shaping and is widely used for suits, trousers and structured dresses.'), 'tailoring'],
        ['tweed', '03', P('粗花呢', 'Tweed'), P('纹理明显 · 结构感强', 'Textured · Structured'), P('织纹较松、厚度较高，通常需要粘合衬或里布稳定。毛边也可保留为装饰。', 'A thicker, often open weave that usually needs interfacing or lining for stability. Fringed edges can be used decoratively.'), 'tailoring'],
        ['linen', '04', P('亚麻布', 'Linen'), P('透气 · 易产生折痕', 'Breathable · Creases easily'), P('吸湿透气、轮廓清爽，穿着后会形成自然折痕。裁剪前应先水洗或蒸汽预缩。', 'Breathable and crisp with natural wear creases. Wash or steam-shrink the fabric before cutting.'), 'natural'],
        ['velvet', '05', P('丝绒', 'Velvet'), P('有绒毛方向 · 光泽深邃', 'Directional pile · Rich depth'), P('绒毛方向会改变颜色深浅，所有裁片必须同向排料；整烫时使用针板，避免压平绒面。', 'The pile changes the apparent color, so every piece must face the same direction. Use a needle board to avoid crushing it while pressing.'), 'luxury'],
        ['organza', '06', P('欧根纱', 'Organza'), P('透明 · 轻薄挺括', 'Sheer · Light and crisp'), P('重量轻但支撑力强，适合蓬松袖、裙撑和透明叠层。缝份可见，内部处理必须整洁。', 'Lightweight but crisp, making it useful for full sleeves, underskirts and sheer layers. Visible seam allowances require clean finishing.'), 'light'],
        ['denim', '07', P('牛仔布（丹宁）', 'Denim'), P('耐磨 · 随穿着塑形', 'Durable · Moulds with wear'), P('斜纹结构结实，克重越高越挺。厚料应减少多层交叠，并根据克重选择牛仔针。', 'A durable twill that becomes firmer as fabric weight increases. Reduce bulky intersections and choose a denim needle to match the weight.'), 'utility'],
        ['leather', '08', P('皮革', 'Leather'), P('有记忆性 · 针孔不可逆', 'Shape memory · Permanent holes'), P('不会像布料一样自行恢复，针孔也无法消失。纸样和缝线位置必须在正式裁剪前确认。', 'Unlike woven cloth, leather does not recover from needle holes. Confirm the pattern and seam placement before cutting.'), 'luxury']
    ]
    main.innerHTML = title('04  /  FABRIC MATERIALS', P('布料材质', 'Fabrics & materials'), P('了解垂坠性、回弹性、克重和表面结构，再为纸样选择合适的布料。', 'Understand drape, recovery, weight and surface structure before matching fabric to a pattern.')) +
        '<div class="material-filter" role="group" aria-label="' + T('筛选布料', 'Filter fabrics') + '"><button class="on" data-filter="all">' + T('全部', 'All') + '</button><button data-filter="light">' + T('轻薄面料', 'Lightweight') + '</button><button data-filter="tailoring">' + T('西装面料', 'Tailoring') + '</button><button data-filter="natural">' + T('天然纤维', 'Natural fibre') + '</button><button data-filter="luxury">' + T('特殊质感', 'Special surfaces') + '</button><button data-filter="utility">' + T('耐用面料', 'Utility') + '</button></div>' +
        '<section class="texture-grid">' + textiles.map(([texture, no, name, trait, note, group]) => '<article data-group="' + group + '"><div class="texture-sample texture-' + texture + '"><span>' + no + '</span></div><small>' + trait + '</small><h2>' + name + '</h2><p>' + note + '</p></article>').join('') + '</section>'
    document.querySelectorAll('.material-filter button').forEach(button => button.onclick = () => {
        document.querySelectorAll('.material-filter button').forEach(item => item.classList.toggle('on', item === button))
        document.querySelectorAll('.texture-grid article').forEach(card => { card.hidden = button.dataset.filter !== 'all' && card.dataset.group !== button.dataset.filter })
    })
}
if (page === 5) {
    const palettes = [
        [P('酒红工坊', 'Burgundy atelier'), '64172c a85c65 d8b0a6 f2e6d8 2a2020'],
        [P('午夜剪裁', 'Midnight tailoring'), '111827 26354a 667085 b8c1cc f4f1eb'],
        [P('矿物中性', 'Mineral neutrals'), '312f2c 736d63 aaa296 d8d0c3 f5f0e8'],
        [P('花园粉彩', 'Garden pastels'), '7f9b86 bbc9ad e8d8b7 d8a6a6 8b6072'],
        [P('珠宝色', 'Jewel tones'), '173f35 126e62 204b7a 5b2b66 b58b2a'],
        [P('高定黑白', 'Couture monochrome'), '0c0c0d 424245 8c8b88 d9d6d0 faf8f3']
    ]
    const tones = [P('主色', 'Key'), P('柔和', 'Soft'), P('深调', 'Deep'), P('反差', 'Contrast')]
    const paletteHtml = palettes.map(([name, colors], index) => '<article><small>0' + (index + 1) + '</small><h3>' + name + '</h3><div class="palette-strip">' + colors.split(' ').map(color => '<button style="--color:#' + color + '" data-color="#' + color + '" aria-label="#' + color + '"><span>#' + color.toUpperCase() + '</span></button>').join('') + '</div></article>').join('')
    main.innerHTML = title('05  /  COLOR ATELIER', P('颜色工作间', 'Color atelier'), P('从主色出发，观察明度、冷暖与对比，而不是孤立地选择一个色号。', 'Start with a key color and read value, temperature and contrast rather than choosing a swatch in isolation.')) +
        '<section class="color-lab"><div class="color-control"><small>' + P('选择主色', 'Choose a key color') + '</small><h2 id="color-value">#64172C</h2><input id="color-picker" type="color" value="#64172c" aria-label="' + T('选择颜色', 'Choose color') + '"><p>' + P('一组色彩必须同时看：主色决定气质，柔和色决定肤感，深调决定轮廓，反差色决定记忆点。', 'Read a colour group at once: key for attitude, soft for skin, deep for silhouette, contrast for memory.') + '</p></div><div class="color-preview" id="color-preview"><span>' + tones[0] + '</span><span>' + tones[1] + '</span><span>' + tones[2] + '</span><span>' + tones[3] + '</span></div>' +
        // The same four colours worn in 3D: a dress draped in the browser, one figure per colour (see src/scan/color-stage.js).
        '<figure class="color-stage" id="color-stage" data-turn aria-label="' + P('四种颜色的 3D 试穿', 'The four colours worn in 3D') + '"><figcaption>' + tones.map(tone => '<span><b>' + tone + '</b><i></i></span>').join('') + '</figcaption></figure>' +
        '<p class="color-stage-note">' + P('同一条真丝连衣裙，四种颜色。指针移上去（或轻点）旋转，点击定住，再点继续。', 'One silk dress in four colours. Hover or tap to turn the figures, click to hold, click again to carry on.') + '</p></section>' +
        '<section class="palette-gallery">' + paletteHtml + '</section>'
    const clamp = value => Math.max(0, Math.min(255, value))
    const renderColor = hex => {
        const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
        const mix = amount => '#' + rgb.map(value => clamp(Math.round(value + amount)).toString(16).padStart(2, '0')).join('')
        $('#color-value').textContent = hex.toUpperCase()
        $('#color-picker').value = hex
        const colors = [hex, mix(72), mix(-52), '#' + rgb.map(value => (255 - value).toString(16).padStart(2, '0')).join('')]
        document.querySelectorAll('#color-preview span').forEach((item, i) => item.style.background = colors[i])
        document.querySelectorAll('#color-stage figcaption i').forEach((item, i) => item.textContent = colors[i].toUpperCase())
        const stage = $('#color-stage')
        stage.dataset.colors = colors.join(' '); stage.dispatchEvent(new Event('colors'))
    }
    $('#color-picker').oninput = event => renderColor(event.target.value)
    document.querySelectorAll('.palette-strip button').forEach(button => button.onclick = () => renderColor(button.dataset.color))
    renderColor('#64172c')
}
if (page === 1) studio()
localizeDetails()

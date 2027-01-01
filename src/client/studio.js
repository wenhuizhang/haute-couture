// Estimate cross-sections against a plain background. Coordinates are image pixels.
function detect(data, w, h) {
  const rgb = (x, y) => { let k = (w * y + x) * 4; return [data[k], data[k + 1], data[k + 2]] }
  let spans = []
  for (let y = 0; y < h; y++) {
    let l = rgb(2, y), r = rgb(w - 3, y), runs = [], start = -1
    for (let x = 0; x < w; x++) {
      let p = rgb(x, y), fg = p.some((c, j) => Math.abs(c - l[j] - (r[j] - l[j]) * x / w) > 41)
      if (fg && start < 0) start = x
      if (!fg && start >= 0) { if (x - start > w * .027) runs.push([start, x]); start = -1 }
    }
    let mid = runs.find(([a, b]) => a < w * .5 && b > w * .5)
    if (mid || runs.some(([a, b]) => a < w * .65 && b > w * .35)) spans.push({ y, mid, all: [runs[0][0], runs.at(-1)[1]] })
  }
  if (spans.length < h * .5) return null
  let top = spans[0].y, H = spans.at(-1).y - top
  let found = [.24, .39, .51].map((f, i) => {
    let band = spans.filter(s => s.mid && Math.abs((s.y - top) / H - f) < .028).map(s => [s.y, ...(i === 0 ? s.all : s.mid)]).sort((a, b) => a[2] - a[1] - b[2] + b[1])
    return band[Math.floor(band.length * (i === 1 ? .25 : i === 0 ? .82 : .45))]
  })
  return found.every(a => a && (a[2] - a[1]) / H > .085 && (a[2] - a[1]) / H < .48) ? found : null
}
function classify(s, w, h) {
  if (w >= .95 * Math.max(s, h)) return 2
  if (h > s * 1.09) return 1
  if (s > h * 1.09) return 5
  return w < .78 * Math.min(s, h) ? 3 : 4
}
// Two identical panels. Inner arc of both panels must pass over the hip.
function panel(hip, ease, len, full) {
  const angle = full ? Math.PI : Math.PI / 2, r = (hip + ease) / (2 * angle), R = r + len
  return { angle, r, R, width: full ? 2 * R : R }
}
function studio() {
  main.innerHTML = title('03  /  LOCAL FITTING ROOM', T('本地多视图量体与纸样', 'Local multi-view fitting & patterns'), T('使用 3–6 张照片、实测身高和 A4 标定生成近似 3D、估算尺寸、设计建议和基础纸样。照片不离开浏览器。', 'Use 3–6 photos, measured height and A4 calibration to build an approximate 3D body, estimated measurements, design advice and base patterns. Photos never leave this browser.')) +
    '<div class="tool-switch" role="tablist" aria-label="' + T('工具', 'Tools') + '"><button type="button" role="tab" data-tool="scan" aria-selected="true" class="on">' + T('照片量体与纸样', 'Photo measuring & patterns') + '</button><button type="button" role="tab" data-tool="3d" aria-selected="false">' + T('3D 虚拟试衣', '3D virtual fitting') + '</button></div>' +
    '<div id="scan-app"><p class="scan-loading">' + T('正在加载本地量体工具…', 'Loading the local fitting workbench…') + '</p></div><div id="drape-app" hidden></div>'
  if (window.ScanWorkbench) window.ScanWorkbench.mount()
  return
  let cache = JSON.parse(sessionStorage.getItem('settings') || 'null'); sessionStorage.removeItem('settings')
  let sel = cache ? +cache.i : params.has('i') ? id : 4
  main.innerHTML = title('03  /  LOCAL FITTING ROOM', T('试衣工作室', 'Fitting room'), T('照片只在当前浏览器中分析。可跳过照片，直接选择身形、填写实测值。切换语言将清除照片。', 'Photo analysis stays in this browser. Skip it to enter measurements directly. Changing language clears the photo.')) +
    '<section class="split"><article><h3>01　' + T('正面轮廓', 'Front silhouette') + '</h3><p>' + T('单人正面站立，头脚完整居中，双臂略离躯干。穿贴身衣服，选纯色对比背景。', 'Stand centred, head to toe, arms slightly apart. Use fitted clothes and a plain contrasting background.') + '</p><label class="cta">' + T('选择照片', 'Choose photo') + ' ↑<input id="file" type="file" accept="image/jpeg,image/png,image/webp" hidden></label> <button id="sample">' + T('试用示例', 'Try sample') + '</button> <button id="clear">' + T('清除', 'Clear') + '</button><p id="msg" role="status"></p><canvas hidden></canvas><p id="ratio"></p><p>' + T('拖动彩色端点校正肩、腰、胯。正面宽度不等于围度。衣物、手臂和镜头会影响结果。', 'Drag the endpoints to correct shoulder, waist and hip lines. Widths are not girths. Clothing, arms and perspective affect results.') + '</p><details><summary>' + T('如何判断？', 'How does it work?') + '</summary>' + T('按背景色差找轮廓。腰宽达到肩胯较宽者的 95% 时提示苹果型，否则肩胯相差超过约 9% 提示梨型或宽肩型；余下腰宽小于较窄者的 78% 提示沙漏型，否则提示直身。阈值仅作造型参考。身高和丰满度请自行选择。', 'Background contrast estimates widths. Waist at least 95% of the wider end suggests apple. Otherwise over 9% shoulder/hip imbalance suggests broad shoulders or pear. For the rest, waist below 78% of the narrower end suggests hourglass, otherwise straight. Styling heuristics only. Choose stature or fullness manually.') + '</details></article><article><h3>02　' + T('身形与调整', 'Profile & adjustment') + '</h3><select id="shape" aria-label="Profile">' + D.map((a, i) => '<option value="' + i + '">' + a[0] + '</option>').join('') + '</select><div id="advice"></div></article></section>' +
    '<h2>03　' + T('松紧腰圆裙制版', 'Elastic-waist skirt draft') + '</h2><section class="split"><article><p>' + T('下方为示例尺寸，请换成软尺实测值。裙长从腰头下缘起算。', 'Replace sample values with tape measurements. Length starts below the waistband.') + '</p>' +
    T(['腰围', '臀围', '裙长', '穿脱余量', '布幅'], ['Waist', 'Hip', 'Length', 'Pull-on ease', 'Fabric width']).map((n, i) => '<label class="field">' + n + ' (cm)<input type="number" step="0.1" min="' + [35, 45, 15, 2, 60][i] + '" max="' + [200, 230, 150, 30, 320][i] + '" value="' + (cache?.values[i] ?? [70, 96, 60, 6, 150][i]) + '"></label>').join('') + '<select id="cut" aria-label="Cut"><option>' + T('半圆裙 · 轻放摆', 'Half circle · moderate') + '</option><option>' + T('全圆裙 · 大放摆', 'Full circle · sweeping') + '</option></select><p>' + T('输出前后相同的两片净样和独立腰头。按 100% 打印，核对 5 cm 方框。侧缝与腰缝另加 1 cm，底摆另加 1.5 cm。先做坯布样衣。', 'Cut two identical panels and a separate waistband. Print at 100% and verify the 5 cm square. Add 1 cm at side and waist seams and 1.5 cm at hem. Test a muslin first.') + '</p></article><article id="draft" aria-live="polite"></article></section>'
  const cv = $('canvas'), ctx = cv.getContext('2d'), shape = $('#shape'), cut = $('#cut'), num = [...document.querySelectorAll('input[type=number]')]
  let lines = [], pic, drag = null, seq = 0
  function advice() {
    const a = D[shape.value]; $('#advice').innerHTML = '<div class="art mini">' + person(+shape.value) + fig(+shape.value) + '</div><b>' + a[2] + '</b><p>' + a[5] + '</p>' + a[6] + '<p>' + a[7] + '</p><a href="' + url(1, shape.value) + '">' + T('查看完整试衣卡', 'Full fit card') + ' ↗</a>'
  }
  cut.selectedIndex = cache?.cut || 0; shape.value = sel; shape.onchange = () => { advice(); draw() }; advice()
  function paint() {
    ctx.putImageData(pic, 0, 0)
    lines.forEach(([y, l, r], i) => { ctx.strokeStyle = 'white'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(l, y); ctx.lineTo(r, y); ctx.stroke(); ctx.strokeStyle = ctx.fillStyle = ['#9d183b', '#126570', '#bd5409'][i]; ctx.lineWidth = 3; ctx.stroke(); for (let x of [l, r]) { ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill() } })
    let [s, w, h] = lines.map(a => a[2] - a[1]); shape.value = classify(s, w, h)
    $('#ratio').textContent = T('肩 / 腰 / 胯宽比　', 'Shoulder / waist / hip　') + [s, w, h].map(v => (v / h).toFixed(2)).join(' / ') + ' → ' + D[shape.value][0]
    advice(); draw()
  }
  function clear() {
    seq++; drag = null; pic = null; lines = []; cv.hidden = true; cv.width = 1; $('#file').value = ''; $('#ratio').textContent = $('#msg').textContent = ''; shape.value = sel; advice(); draw()
  }
  $('#clear').onclick = clear
  async function read(file) {
    clear(); let token = seq, src
    try {
      if (file && (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) || file.size > 20e6)) throw Error()
      let img = new Image(); img.src = file ? (src = URL.createObjectURL(file)) : 'a.png'; await img.decode(); if (seq !== token) return
      let width = file ? img.width : 384, ar = width / img.height
      if (ar < .18 || ar > 2) throw Error()
      cv.height = 720; cv.width = Math.round(ar * 720); ctx.drawImage(img, file ? 0 : 1152, 0, width, img.height, 0, 0, cv.width, 720)
      pic = ctx.getImageData(0, 0, cv.width, 720); lines = detect(pic.data, cv.width, 720)
      if (!lines) { $('#msg').textContent = T('轮廓不清。请更换照片或手选身形。', 'Unclear outline. Try a new photo or select manually.'); cv.hidden = false; return }
      cv.hidden = false; $('#msg').textContent = T('初步估计，请对照照片调整三条线。', 'Estimate only. Check all three lines.'); paint()
    } catch { $('#msg').textContent = T('请选 20 MB 内的 JPG、PNG 或 WebP 正面照。', 'Choose a front-facing JPG, PNG or WebP under 20 MB.') } finally { if (src) URL.revokeObjectURL(src) }
  }
  $('#sample').onclick = () => read(null); $('#file').onchange = e => { if (e.target.files[0]) read(e.target.files[0]) }
  function point(e) { let b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * cv.width / b.width, (e.clientY - b.top) * cv.height / b.height] }
  cv.onpointerdown = e => { if (!lines) return; let [x, y] = point(e), d = 45; lines.forEach((a, i) => { for (let j of [1, 2]) { let v = Math.hypot(x - a[j], y - a[0]); if (v < d) { drag = [i, j]; d = v } } }); if (drag) cv.setPointerCapture(e.pointerId) }
  cv.onpointermove = e => { if (!drag) return; let [x, y] = point(e), [i, j] = drag, a = lines[i]; a[0] = Math.min((lines[i + 1]?.[0] ?? 720) - 10, Math.max((lines[i - 1]?.[0] ?? 0) + 10, y)); a[j] = Math.min(j === 1 ? a[2] - 16 : cv.width, Math.max(j === 1 ? 0 : a[1] + 16, x)); paint() }
  cv.onpointerup = cv.onpointercancel = () => drag = null
  let link
  function draw() {
    if (link) URL.revokeObjectURL(link)
    let [wa, hip, eLength, ease, cloth] = num.map(n => n.valueAsNumber), out = $('#draft')
    if (num.some(n => !n.value || !n.validity.valid)) { out.textContent = T('请检查尺寸范围。', 'Check measurements and allowed ranges.'); return }
    let full = cut.selectedIndex, H = Math.max(hip, wa), { r, R, width, angle } = panel(H, ease, eLength, full), c = full ? R : 0, L = H + ease, W = Math.max(L, width, 40) + 8
    let path = full ? `M0 0A${R} ${R} 0 0 0 ${2 * R} 0H${R + r}A${r} ${r} 0 0 1 ${R - r} 0Z` : `M${r} 0H${R}A${R} ${R} 0 0 1 0 ${R}V${r}A${r} ${r} 0 0 0 ${r} 0Z`
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}cm" height="${R + 32}cm" viewBox="0 0 ${W} ${R + 32}"><g transform="translate(4 4)" stroke="#651c30" fill="#f8eee1" stroke-width=".12"><path d="${path}"/><rect y="${R + 4}" width="${L}" height="8"/><rect y="${R + 16}" width="5" height="5"/><g stroke="none" fill="#551627" font-size="2"><text y="${R + 2.7}">${T('裙片 × 2 · 净样', 'Panel × 2 · no allowances')} / ${L.toFixed(1)} cm</text><text x="2" y="${R + 9}">${T('腰头', 'Band')} × 1　${L.toFixed(1)} × 8 cm</text><text x="7" y="${R + 20}">5 cm　/　HAUTE COUTURE</text></g></g></svg>`
    link = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    out.innerHTML = '<div class="paper">' + svg + '</div><p>' + T('内半径 / 外半径', 'Inner / outer radius') + '　' + r.toFixed(2) + ' / ' + R.toFixed(2) + ' cm<br>' + T('裙口总长 / 下摆总长', 'Opening / hem') + '　' + L.toFixed(1) + ' / ' + (R * 2 * angle).toFixed(1) + ' cm</p><p>' + T('每片圆心角', 'Each panel') + ' ' + (full ? 180 : 90) + '° · r = ' + L.toFixed(1) + ' / ' + (full ? '2π' : 'π') + '</p>' + (width + 4 > cloth ? '<b>' + T('按图横排超布幅，需分片或更宽布料。', 'Too wide across the bolt. Split panels or use wider cloth.') + '</b>' : '') + '<p>' + T('腰头对折成 4 cm。松紧带以实测腰围 ' + wa + ' cm 为试配起点，确认拉伸后能通过臀部。斜丝部位悬挂后再修齐。', 'Fold for a 4 cm casing. Start testing elastic at ' + wa + ' cm and ensure it stretches over the hips. Hang before levelling bias sections.') + '</p><a download="Form-Style.svg" class="cta" href="' + link + '">' + T('下载实尺 SVG', 'Download full-scale SVG') + ' ↓</a>'
  }
  num.forEach(n => n.oninput = draw); cut.onchange = draw; draw()
}

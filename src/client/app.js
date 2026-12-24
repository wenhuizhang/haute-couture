const $=s=>document.querySelector(s),main=$('main'),params=new URLSearchParams(location.search)
let E=lang!=='zh',T=tr,D=translatedAtlas()
const pages=['index','shapes','houses','notes','studio'],names=T(['首页','身形图鉴','品牌比较','制版笔记','试衣工作室'],['Home','Silhouettes','Houses','Notebook','Fitting room']);if(extra)names.splice(0,5,...L.slice(2,7))
const page=Math.max(0,pages.indexOf(location.pathname.split('/').pop().split('.')[0]))
function url(p,i=''){return pages[p]+'.html?lang='+lang+(i!==''?'&i='+i:'')}
function person(i){return '<div class="person" role="img" aria-label="'+D[i][0]+'" style="background-image:url('+ (i<4?'a':'b')+'.png);background-position:'+([0,32.5,66.67,100,0,33.33,66.67,100][i])+'% center"></div>'}
function swatches(s){return '<div class="sw">'+s.split(' ').map(c=>'<i style="background:#'+c+'"></i><small>#'+c+'</small>').join('')+'</div>'}
function grid(){return '<div class="grid">'+D.map((r,i)=>'<a href="'+url(1,i)+'">'+person(i)+'<b>0'+(i+1)+'　'+r[0]+' ↗</b><p>'+r[2]+'</p></a>').join('')+'</div>'}
function title(k,h,p){return '<small>'+k+'</small><h1>'+h+'</h1><p>'+p+'</p>'}
let id=Number(params.get('i'));if(!D[id])id=0
document.documentElement.lang=lang==='zh'?'zh-Hans':lang;document.title=names[page]+' — FORM / STYLE'
$('header').innerHTML='<a class="logo" href="'+url(0)+'">FORM <em>/</em> STYLE</a><nav>'+names.map((n,i)=>'<a class="'+(i===page?'on':'')+'" href="'+url(i)+'">'+n+'</a>').join('')+'</nav>'
setupLanguages()
$('footer').innerHTML='FORM / STYLE　　 '+T('私人订制　·　只买对的，不买贵的','Bespoke   /   Buy for fit, not price.')+'　　<a href="'+url(3)+'">'+T('方法与来源','Methods & sources')+' ↗</a>'
if(!page){
main.innerHTML='<section class="hero"><div>'+title('N° 01　 /　 ATELIER DE COUPE',T('私人订制','The fitting room'),T('只买对的，不买贵的。','Buy for fit, not price.'))+'<p>'+T('从肩线到裙摆，读懂衣服为什么合身。用正面照观察比例，再用实测尺寸画出第一张裙装纸样。','Read a silhouette from shoulder to hem. Check your proportions with a front view, then draft a skirt from your measurements.')+'</p><a class="cta" href="'+url(4)+'">'+T('开始试衣','Start a fitting')+'　↗</a>　<a href="'+url(2)+'">'+T('对比 20 个品牌','Compare 20 houses')+' →</a></div><div class="trio">'+[0,3,6].map(person).join('')+'</div></section><h2>'+T('八种身形，八个制版问题','Eight silhouettes, eight fitting questions')+'</h2>'+grid()
}
if(page===1){
let a=D[id];main.innerHTML=title('01 — 08  /  FIT ATLAS',a[0],a[1])+'<div class="tabs">'+D.map((r,i)=>'<a class="'+(i===id?'on':'')+'" href="'+url(1,i)+'">'+r[0]+'</a>').join('')+'</div><section class="split"><div class="art">'+person(id)+fig(id)+'</div><article><small>'+a[3]+'　/　'+a[2]+'</small>'+T(['量体观察','纸样调整','上身效果','面料性能','试穿检查'],['Measure','Pattern change','On the body','Textiles','Fit test']).map((t,i)=>'<p><b>'+t+'</b>　'+a[i+4]+'</p>').join('')+'<p>'+a[9]+' · '+a[10]+'</p>'+swatches(a[11])+'<p>'+T('灰虚线为基准，红线示意调整。数值为例，身形可以重叠。','Grey dashes mark reference lines. Red shows an adjustment. Dimensions are examples and profiles can overlap.')+'</p><a class="cta" href="'+url(4,id)+'">'+T('用此身形制版','Draft with this profile')+' →</a>　<a href="0'+(id<4?id+1:id+2)+'.png" download>'+T('下载中文海报','Chinese poster')+' ↓</a></article></section>'
}
if(page===2){
const dims=T(['曲线','权威','性感','前卫','低调','日常'],['Curves','Authority','Sensuality','Experiment','Restraint','Everyday wear'])
const rowLabels=T(['廓形代码','穿着场景','品牌故事'],['Silhouette code','Occasion','House note'])
main.innerHTML=title('20  /  DESIGN CODES',T('品牌比较','House codes'),T('选择两家对照。设计师代表不同历史时期，色号、穿着场景与评分是编辑解读，非官方数据。','Compare two houses. Designers span different eras. Palettes, audiences and ratings are editorial readings.'))+
'<section class="house-compare"><div class="compare-pills">'+houses.map((h,j)=>'<button type="button" data-j="'+j+'">'+h[0]+'</button>').join('')+'</div>'+
'<div class="compare-toolbar"><input type="search" id="house-q" placeholder="'+T('搜索品牌…','Search houses…')+'" aria-label="'+T('搜索品牌','Search houses')+'"></div>'+
'<div class="compare-stage">'+[0,1].map(i=>'<div class="compare-slot"><label>'+T('品牌','House')+' '+(i+1)+'</label><select class="compare-select" aria-label="House '+(i+1)+'">'+houses.map((h,j)=>'<option value="'+j+'">'+h[0]+'</option>').join('')+'</select><div class="compare-card"></div></div>').join('')+'<p class="compare-vs" aria-hidden="true">VS</p></div>'+
'<div class="compare-rows" id="compare-rows"></div></section>'+
'<h2>'+T('全部品牌','Directory')+'</h2><div class="house-dir catalog" id="house-dir">'+houses.map((h,j)=>'<article data-name="'+h[0].toLowerCase()+'"><h3>'+h[0]+'</h3>'+(look?'<b>'+look[32+j]+'</b><br>':'')+h[2+Number(E)]+'<p>'+h[4+Number(E)]+'</p>'+swatches(h[6])+'</article>').join('')+'</div>'
function bar(v,side){const w=Math.min(10,Math.max(0,v))*10;return '<div class="bar-wrap bar-'+side+'"><div class="bar" style="width:'+w+'%"></div><span class="bar-val">'+v+'</span></div>'}
function paintCard(slot,j){const h=houses[j],el=slot.querySelector('.compare-card');el.innerHTML='<h2>'+h[0]+'</h2>'+(look?'<p class="compare-tag">'+look[32+j]+'</p>':'')+'<p class="compare-designers"><small>'+h[1]+'</small></p>'+swatches(h[6])}
function paintRows(a,b){const ha=houses[a],hb=houses[b],box=$('#compare-rows')
const textRows=[[rowLabels[0],ha[2+Number(E)],hb[2+Number(E)]],[rowLabels[1],ha[4+Number(E)],hb[4+Number(E)]],[rowLabels[2],profiles[a][+E],profiles[b][+E]]]
box.innerHTML=textRows.map(([t,l,r])=>'<div class="compare-row compare-text"><div class="compare-cell">'+l+'</div><div class="compare-dim">'+t+'</div><div class="compare-cell">'+r+'</div></div>').join('')+
dims.map((t,j)=>{const va=parseInt(ha[7][j],16),vb=parseInt(hb[7][j],16);return '<div class="compare-row"><div class="compare-cell">'+bar(va,'l')+'</div><div class="compare-dim">'+t+'</div><div class="compare-cell">'+bar(vb,'r')+'</div></div>'}).join('')}
function syncPair(){const sel=[...document.querySelectorAll('.compare-select')];let pair=params.get('pair')?.split(',');pair?.forEach((v,n)=>{if(houses[+v])sel[n].value=+v});const a=+sel[0].value,b=+sel[1].value;paintCard(sel[0].closest('.compare-slot'),a);paintCard(sel[1].closest('.compare-slot'),b);paintRows(a,b);params.set('pair',[a,b].join(','));history.replaceState(null,'',location.pathname+'?'+params)}
const selects=document.querySelectorAll('.compare-select');selects.forEach(s=>s.onchange=syncPair)
document.querySelectorAll('.compare-pills button').forEach(btn=>{btn.onclick=()=>{const j=+btn.dataset.j,sel=[...selects];if(+sel[0].value!==j&&+sel[1].value!==j)sel[0].value=j;else if(+sel[1].value!==j)sel[1].value=j;else sel[0].value=j;syncPair()}})
$('#house-q').oninput=e=>{const q=e.target.value.trim().toLowerCase();document.querySelectorAll('#house-dir article').forEach(el=>{el.hidden=q&&!el.dataset.name.includes(q)})}
syncPair()
}
if(page===3){
main.innerHTML=title('02  /  PATTERN ENGINEERING',T('制版笔记','Pattern notebook'),T('先标人体基准线，后定衣服结构。','Mark body landmarks before drawing seams.'))+'<div class="catalog">'+notes.map(r=>'<article><h3>'+r[+E]+'</h3>'+r[2+Number(E)]+'</article>').join('')+'</div><h2>'+T('同一人体，六件西装','One body, six jackets')+'</h2><p>'+T('胸／腰／臀 88／68／94 cm。教学实验，非品牌原版。','Bust / waist / hip 88 / 68 / 94 cm. Teaching simulation, not proprietary patterns.')+'</p><div style="overflow:auto"><table>'+[T(['风格','胸围','腰围','单肩延伸','肩垫厚','后中长','胸松量','腰松量'],['Style','Bust','Waist','Shoulder extension','Pad','Back length','Bust ease','Waist ease']),...['Chanel 98 92 0.5 0.5 52 10 24','Dior 94 73 0 0.5 60 6 5','Armani 104 96 1 0 72 16 28','Saint-Laurent 98 78 3 1.5 76 10 10','McQueen 94 72 4 2 66 6 4','Balenciaga 124 120 9 2.5 85 36 52'].map(l=>l.split(' '))].map(r=>'<tr><td>'+r.join('</td><td>')+'</td></tr>').join('')+'</table></div><h2>'+T('方法与来源','Methods & sources')+'</h2><p><a href="https://www.iso.org/standard/61686.html">ISO 8559-1 · Anthropometry ↗</a>　<a href="https://www.cashmerette.com/pages/full-bust-adjustment">Cashmerette · FBA ↗</a>　<a href="https://www.seamwork.com/sewing-tutorials/how-to-lengthen-and-shorten-a-sewing-pattern">Seamwork · Length ↗</a></p><h2>'+T('中文海报原图','Original posters in Chinese')+'</h2><div class="catalog">'+Array.from({length:9},(_,i)=>'<a href="0'+(i+1)+'.png" download><img loading="lazy" width="100%" alt="Poster '+(i+1)+'" src="0'+(i+1)+'.png"></a>').join('')+'</div>'
}
if(page===4)studio()
localizeDetails()

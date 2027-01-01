const fs=require('node:fs'), assert=require('node:assert/strict'),vm=require('node:vm')
const context={assert}
vm.runInNewContext(['content','fig','scan-core','studio'].map(n=>fs.readFileSync('dist/'+n+'.js','utf8')).join('\n')+`
assert.equal(houses.length,20);assert.equal(profiles.length,20)
for (let i=0;i<8;i++){assert.equal(cn[i].length,12); assert.equal(en[i].length,12);assert.ok(fig(i).includes('path'))}
for(let full of [false,true])for(let hip of [60,96,175]){
 let {angle,r,R}=panel(hip,6,60,full)
 assert.ok(Math.abs(r*angle*2-hip-6)<1e-7)
 assert.ok(Math.abs(R-r-60)<1e-7)
}
assert.equal(detect(new Uint8ClampedArray(40000),100,100),null)
assert.equal(classify(110,80,130),1)
assert.equal(classify(110,70,110),3)
assert.equal(classify(135,100,110),5)
assert.equal(classify(110,110,110),2)
assert.equal(classify(110,90,110),4)

assert.ok(Math.abs(ellipseCircumference(30,20)-79.327)<.01)
const px=new Uint8ClampedArray(100*160*4);px.fill(255)
for(let y=8;y<152;y++)for(let x=35;x<65;x++){let k=(y*100+x)*4;px[k]=px[k+1]=px[k+2]=0}
const silhouette=sampleSilhouette(px,100,160)
assert.ok(silhouette&&silhouette.bodyPx>130)
assert.ok(silhouette.widths.waist>25)

const widths={neck:70,shoulder:160,highBust:150,chest:155,underbust:140,waist:120,highHip:150,hips:170,upperLeg:80,knee:60,calf:55}
const mock=(type,factor=1)=>({type,a4Pixels:100,analysis:{silhouette:{bodyPx:600,widths:Object.fromEntries(Object.entries(widths).map(([k,v])=>[k,v*factor]))},quality:{score:.9,warnings:[]},a4:{longEdgePx:100}}})
const profile=estimateMeasurements([mock('front'),mock('back',.98),mock('right',.70),mock('left',.72)],165)
assert.ok(profile.measurements.chest.valueCm>profile.measurements.waist.valueCm)
assert.ok(profile.measurements.chest.rangeCm[0]<profile.measurements.chest.valueCm)
assert.equal(profile.measurements.chest.confirmed,false)
assert.equal(meshRings(profile).length,10)
assert.ok(['pear','hourglass','straight','apple','broad-shoulder','petite','tall'].includes(classifyProfile(profile).code))
`,context)
console.log('Content, geometry, multi-view measurements and profile rules passed.')
const dict=['content','languages','technical','i18n'].map(n=>fs.readFileSync('dist/'+n+'.js','utf8')).join('\n')
let codes=vm.runInNewContext(dict+';[...Ls.keys()]',{URLSearchParams,location:{search:''},document:{documentElement:{}}})
assert.equal(codes.length,50)
for(const code of codes){
 vm.runInNewContext(dict+`
 assert.equal(lang,code)
 if(extra){assert.equal(L.length,36);assert.ok(L.every(Boolean));assert.equal(tr('','Waist'),L[21]);assert.equal(translatedAtlas()[7][0],L[17])
  // Every navigation label and the home hero must come from the local dictionary, never fall back to English.
  const nav=['Fitting room','Body shapes','Pattern','Fabrics','Color','Houses']
  assert.deepEqual(tr('',nav),[L[6],L[3],L[5],L[30],L[35],L[4]])
  for(const s of ['Design from the body','Enter fitting room','Fabrics & materials','Color atelier'])assert.notEqual(tr('',s),s)}
 if(tech){assert.equal(tech.length,32);assert.equal(book.length,34);assert.equal(look.length,52);assert.ok(tech.every(Boolean))}
 `,{assert,code,URLSearchParams,location:{search:'?lang='+code},document:{documentElement:{}}})
}
console.log('50 locales passed')

assert.ok(fs.statSync('dist/scan-workbench.js').size>500000)
assert.ok(fs.statSync('dist/models/pose_landmarker_lite.task').size>5000000)
assert.ok(fs.existsSync('dist/models/mediapipe/wasm/vision_wasm_internal.wasm'))
const html=fs.readFileSync('dist/studio.html','utf8')
assert.ok(html.includes("worker-src 'self' blob:"))
assert.ok(html.includes('scan-workbench.js'))
assert.match(html,/href="style\.css\?v=[0-9a-f]{10}"/)
assert.match(html,/src="app\.js\?v=[0-9a-f]{10}"/)
for(const token of ['Circle Skirt','Pencil Skirt','Body Block','Trouser Block'])assert.ok(fs.readFileSync('dist/scan-workbench.js','utf8').includes(token))
console.log('Local model, CSP, worker and pattern bundle passed')

// 3D fitting core: body model, garments, cloth solver, fit report, flat pattern and export.
vm.runInNewContext(fs.readFileSync('dist/drape-core.js','utf8')+`
const C=DrapeCore
for(const spec of [C.DEFAULT_BODY,{height:155,chest:82,underbust:71,waist:66,hips:88,shoulder:36},{height:165,chest:110,underbust:96,waist:92,hips:116,shoulder:42}]){
 const body=C.makeBody(spec)
 for(const level of ['chest','waist','hips'])assert.ok(Math.abs(C.bodyGirth(body,level)-spec[level])<.6,level+' girth follows the measurement')
 assert.ok(C.bodyMeshes(body).every(m=>m.positions.length%3===0&&m.indices.every(i=>i<m.positions.length/3)))
}
const body=C.makeBody(C.DEFAULT_BODY),finite=a=>a.every(Number.isFinite)
for(const kind of Object.keys(C.GARMENTS)){
 const cloth=C.buildGarment(body,{kind}),sim=C.createSim(cloth,body,C.FABRICS.wool)
 assert.ok(cloth.n>500&&cloth.tris.length%3===0&&cloth.cut.length===cloth.n,kind)
 for(let f=0;f<4;f++)sim.step(1/60,4)
 assert.ok(finite(cloth.pos),kind+' stays finite')
 const pinned=[...cloth.pinned.keys()].filter(i=>cloth.pinned[i])
 assert.ok(pinned.length>0&&pinned.every(i=>cloth.pos[i*3+1]>body.L.crotch),kind+' hangs from the body')
 const pieces=C.patternPieces(cloth,sim.measure().strain)
 assert.ok(pieces.length>=1&&pieces.every(p=>p.width>5&&p.height>5&&p.count>=1&&p.bands.length>2),kind+' has flat pieces')
}
// Made to measure: the cut girth is the body girth plus the chosen ease.
const pencil=C.fitReport(C.buildGarment(body,{kind:'pencil',ease:4}),body,C.FABRICS.wool)
assert.deepEqual(pencil.map(r=>r.level),['waist','hips'])
assert.ok(Math.abs(pencil[1].ease-4)<1.2&&pencil[1].verdict==='fitted')
assert.ok(C.fitReport(C.buildGarment(body,{kind:'dress',ease:12}),body,C.FABRICS.wool)[0].ease>C.fitReport(C.buildGarment(body,{kind:'dress',ease:2}),body,C.FABRICS.wool)[0].ease+8)
// A ready-made S on a larger body is too tight in a woven and merely stretched in a knit, and the cloth shows strain.
const large={height:168,chest:96,underbust:84,waist:78,hips:102,shoulder:40},wearer=C.makeBody(large)
const small=C.buildGarment(C.makeBody(C.sizedBody(large,'S')),{kind:'pencil'})
assert.equal(C.fitReport(small,wearer,C.FABRICS.wool)[1].verdict,'too-tight')
assert.equal(C.fitReport(small,wearer,C.FABRICS.jersey)[1].verdict,'stretched')
const tight=C.createSim(small,wearer,C.FABRICS.jersey);for(let f=0;f<6;f++)tight.step(1/60,4)
const easy=C.createSim(C.buildGarment(wearer,{kind:'pencil'}),wearer,C.FABRICS.jersey);for(let f=0;f<6;f++)easy.step(1/60,4)
const peak=a=>a.reduce((m,v)=>Math.max(m,v),0)
assert.ok(peak(tight.measure().strain)>.05&&peak(tight.measure().strain)>peak(easy.measure().strain)*2)
// A full circle opens flat into two half rings, a half circle into two quarter rings.
const sector=k=>C.patternPieces(C.buildGarment(body,{kind:k}))[0]
assert.ok(Math.abs(sector('circle').angle-Math.PI)<.1&&Math.abs(sector('semicircle').angle-Math.PI/2)<.1)
assert.equal(sector('circle').count,2)
const obj=C.exportOBJ([{name:'a',positions:new Float32Array([0,0,0,1,0,0,0,1,0]),indices:new Uint32Array([0,1,2])},{name:'b',positions:new Float32Array([0,0,1,1,0,1,0,1,1]),indices:new Uint32Array([0,1,2])}])
assert.ok(obj.includes('o a')&&obj.includes('f 1 2 3')&&obj.includes('f 4 5 6'))
// Poses move the arms and legs but never the girths; walking swings left and right in opposition.
const reach=b=>Math.max(...b.arms.map(a=>Math.abs(a.points[3].x)))
assert.ok(reach(C.makeBody(C.DEFAULT_BODY,C.POSES.t))>reach(body)+15,'T-pose lifts the arms')
for(const level of ['chest','waist','hips'])assert.ok(Math.abs(C.bodyGirth(C.makeBody(C.DEFAULT_BODY,C.POSES.stride),level)-C.DEFAULT_BODY[level])<.6)
const step=C.walkPose(.25),half=C.blendPose({},C.POSES.t,.5)
assert.ok(step.stride[0]>10&&step.stride[1]<-10&&step.swing[0]<-10&&C.walkPose(.75).stride[0]<-10)
assert.ok(Math.abs(half.arm-(C.DEFAULT_POSE.arm+C.POSES.t.arm)/2)<1e-9)
const posed=C.createSim(C.buildGarment(body,{kind:'jacket'}),body,C.FABRICS.wool)
for(let f=0;f<6;f++){posed.setBody(C.makeBody(C.DEFAULT_BODY,C.blendPose({},C.POSES.open,f/5)));posed.step(1/60,4)}
assert.ok(finite(posed.cloth.pos),'cloth follows a moving body')
// Pattern edits, slits, necklines and open fronts change the cut.
const hipsOf=design=>C.fitReport(C.buildGarment(body,Object.assign({kind:'pencil'},design)),body,C.FABRICS.wool)[1].garment
assert.ok(Math.abs(hipsOf({adjust:{hips:6}})-hipsOf({})-6)<1.5,'a dragged hip point widens the hip girth')
const splitCount=c=>c.tubes.reduce((n,t)=>n+t.splits.length,0)
assert.ok(splitCount(C.buildGarment(body,{kind:'pencil',slit:20}))>splitCount(C.buildGarment(body,{kind:'pencil'})),'a slit opens the side seam')
const opened=C.buildGarment(body,{kind:'coat',front:'open'}),closed=C.buildGarment(body,{kind:'coat',front:'closed'})
assert.ok(splitCount(opened)>splitCount(closed)&&opened.n>closed.n,'an open front has two edges')
assert.ok(opened.seams.length>0&&opened.seams.every(s=>s.kind&&s.points.length>1)&&opened.details.rows.length>3,'seams and trims are described')
const cutAway=c=>c.cut.reduce((n,v)=>n+(v>0?1:0),0)
assert.notEqual(cutAway(C.buildGarment(body,{kind:'dress',neck:'v'})),cutAway(C.buildGarment(body,{kind:'dress',neck:'boat'})))
// Lengths as worn: hem against a landmark, sleeve against the wrist, shoulder width.
const lengths=C.fitLengths(posed.cloth,body)
assert.deepEqual(lengths.map(r=>r.key),['hem','sleeve','shoulder'])
assert.ok(lengths.every(r=>Number.isFinite(r.offset))&&typeof lengths[0].landmark==='string')
// Layers: the shell wraps what is worn underneath and never cuts into the body.
const under=C.buildGarment(body,{kind:'aline',flare:1,length:60}),shell=C.envelope([under],body,.5)
assert.equal(C.envelope([],body),null)
assert.ok(shell.n>10&&finite(Array.from(shell.rx))&&finite(Array.from(shell.rz)))
let wider=0
for(let i=0;i<shell.n;i++){const ring=body.torso.at(Math.min(body.torso.y1,Math.max(body.L.crotch,shell.y0+i*(shell.y1-shell.y0)/(shell.n-1))));if(shell.rx[i]>ring.rx+3)wider++}
assert.ok(wider>3,'the shell is wider than the body where the skirt flares')
const over=C.buildGarment(body,{kind:'coat'}),narrow=C.envelope([under],body,.5,over)
assert.ok(Array.from(narrow.rx).every((v,i)=>v<=shell.rx[i]+1e-6)&&Array.from(narrow.rx).some((v,i)=>v<shell.rx[i]-.5),'a narrower outer garment presses the layers in')
// Trouser legs stride with the legs: they stay out of the column and pad the legs instead.
const slacks=C.buildGarment(body,{kind:'trousers'}),legs=C.envelope([slacks],body,.5)
assert.ok(legs.y0>body.L.crotch-6&&legs.legPad>.5&&legs.legPad<=6&&!shell.legPad,'trousers pad the legs')
const layered=C.createSim(over,body,C.FABRICS.wool,{shell});for(let f=0;f<6;f++)layered.step(1/60,4)
assert.ok(finite(over.pos))
// Self-collision finds contacts in a full skirt and can be switched off.
const full=C.createSim(C.buildGarment(body,{kind:'circle'}),body,C.FABRICS.chiffon||C.FABRICS.wool)
let touched=0;for(let f=0;f<90;f++){full.step(1/60,4);touched=Math.max(touched,full.contacts)}
assert.ok(touched>0&&finite(full.cloth.pos),'folds of a full skirt touch each other')
const plain=C.createSim(C.buildGarment(body,{kind:'circle'}),body,C.FABRICS.wool,{selfCollide:false});for(let f=0;f<20;f++)plain.step(1/60,4)
assert.equal(plain.contacts,0)
`,{assert,Float32Array,Uint32Array,Uint8Array,Int8Array,Int32Array})
assert.ok(html.includes('drape-core.js'))
assert.ok(fs.readFileSync('dist/scan-workbench.js','utf8').includes('drape-stage'))
console.log('3D fitting core passed')

// 3D fitting dictionaries: one script per language, each covering every label of the tool.
{
  const source=fs.readFileSync('src/scan/drape-studio.js','utf8'),codes=fs.readFileSync('src/data/languages.txt','utf8').trim().split('\n').map(line=>line.split('|')[0]).filter(code=>!['zh','en'].includes(code))
  const keys=new Set()
  for(const m of source.matchAll(/\btext\(\s*'(?:[^'\\]|\\.)*'\s*,\s*'((?:[^'\\]|\\.)*)'\s*(?:,\s*'((?:[^'\\]|\\.)*)'\s*)?\)/g))keys.add((m[2]||m[1]).replace(/\\'/g,"'"))
  assert.ok(keys.size>60,'labels of the 3D tool are found in its source')
  const site=fs.readFileSync('src/client/i18n.js','utf8'),files=fs.readdirSync('dist/drape-i18n').filter(name=>name.endsWith('.js'))
  assert.equal(files.length,48)
  assert.deepEqual(files.map(name=>name.slice(0,-3)).sort(),codes.slice().sort())
  const english=new Set(['A-pose','T-pose'])
  for(const code of codes){
    const box={};vm.runInNewContext(fs.readFileSync('dist/drape-i18n/'+code+'.js','utf8'),box)
    const words=box.DrapeWords[code]
    assert.ok(Object.values(words).every(value=>typeof value==='string'&&value.trim()&&!/[<>&"\\`]/.test(value)),code)
    for(const key of keys)assert.ok(words[key]||english.has(key)||site.includes("'"+key.replace(/'/g,"\\'")+"'"),code+' lacks '+key)
  }
  console.log('3D fitting dictionaries passed: '+codes.length+' languages, '+keys.size+' labels')
}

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

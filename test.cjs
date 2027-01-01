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
// The pose model and its WebAssembly load from this site; nothing but the optional translation service is reachable, and no inline or eval'd script runs.
assert.ok(html.includes("script-src 'self' 'wasm-unsafe-eval';")&&html.includes("connect-src 'self' https://translate.googleapis.com;"))
assert.ok(!/script-src[^;]*unsafe-(inline|eval)/.test(html.replace("'wasm-unsafe-eval'",'')))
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
 assert.ok(pieces.length>=1&&pieces.every(p=>p.width>2&&p.height>2&&p.count>=1&&(p.kind==='outline'?p.points.length>6&&p.points.every(pt=>finite(pt)):p.width>5&&p.bands.length>2)),kind+' has flat pieces')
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
const half=C.blendPose({},C.POSES.t,.5)
// Walking: each leg in turn stands almost straight under the body, then bends at the knee and swings forward.
const gait=Array.from({length:40},(_,i)=>C.walkPose(i/40))
assert.ok(Math.max(...gait.map(g=>g.stride[0]))>12&&Math.min(...gait.map(g=>g.stride[0]))<-12&&Math.max(...gait.map(g=>g.knee[0]))>40,'the leg swings and the knee bends')
assert.ok(gait.every(g=>Math.min(g.knee[0],g.knee[1])<6&&g.knee[0]>=0&&g.knee[1]>=0),'one leg is always straight enough to stand on')
assert.ok(Math.abs(C.walkPose(.1).stride[0]-C.walkPose(.6).stride[1])<1e-6&&C.walkPose(.25).swing[0]===-C.walkPose(.25).swing[1],'left and right are half a cycle apart')
const bent=C.makeBody(C.DEFAULT_BODY,{knee:[50,0],stride:[20,0]})
assert.ok(bent.legs[0].foot.y>body.legs[0].foot.y+3&&Math.abs(bent.legs[1].foot.y-body.legs[1].foot.y)<.01,'a bent knee lifts that foot only')
// Trousers stay on through the walk: after three cycles every row of both trouser legs still goes round its own leg,
// although a shin swings further in one frame than it is wide, and the hems ride up with the feet.
{
 const around=(cloth,walker)=>cloth.tubes.filter(tube=>/^leg/.test(tube.name)).every(tube=>{
  const leg=walker.legs[tube.name==='legR'?0:1]
  return tube.rows.slice(1).every(row=>{
   const y=row.reduce((sum,i)=>sum+cloth.pos[i*3+1],0)/row.length,ring=leg.at(Math.max(y,leg.foot.y+.5));let inside=false
   for(let a=0,b=row.length-1;a<row.length;b=a++){const xa=cloth.pos[row[a]*3],za=cloth.pos[row[a]*3+2],xb=cloth.pos[row[b]*3],zb=cloth.pos[row[b]*3+2];if((za>ring.cz)!==(zb>ring.cz)&&ring.cx<(xb-xa)*(ring.cz-za)/(zb-za)+xa)inside=!inside}
   return inside})})
 for(const design of [{kind:'trousers'},{kind:'trousers',flare:1}]){
  let walker=C.makeBody(C.DEFAULT_BODY)
  const cloth=C.buildGarment(walker,design),sim=C.createSim(cloth,walker,C.FABRICS.wool)
  for(let f=0;f<90;f++)sim.step(1/60,6)
  assert.ok(around(cloth,walker))
  let lifted=0
  for(let f=1;f<=78*3;f++){
   walker=C.makeBody(C.DEFAULT_BODY,f<=20?C.blendPose(C.DEFAULT_POSE,C.walkPose(f/78),f/20):C.walkPose(f/78));sim.setBody(walker);sim.step(1/60,6)
   assert.ok(around(cloth,walker),'the legs stay inside the trousers at frame '+f)
   for(const tube of cloth.tubes.filter(tube=>/^leg/.test(tube.name))){const foot=walker.legs[tube.name==='legR'?0:1].foot.y;lifted=Math.max(lifted,foot);assert.ok(tube.rows.at(-1).every(i=>cloth.pos[i*3+1]>=foot+1.4),'the hem rides up with the foot')}
  }
  assert.ok(lifted>8&&finite(cloth.pos))
 }
}
assert.equal(C.bodyMeshes(bent).reduce((n,m)=>n+m.positions.length,0),C.bodyMeshes(body).reduce((n,m)=>n+m.positions.length,0),'the avatar mesh keeps its size in every pose')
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
// Points added by hand let the cut out at their own height only; seams can be unpicked from the hem.
const girthAt=(design,level)=>{const cloth=C.buildGarment(body,Object.assign({kind:'dress'},design)),tube=cloth.tubes[0];let best=0;tube.levels.forEach((v,r)=>{if(Math.abs(v-level)<Math.abs(tube.levels[best]-level))best=r});return tube.circ[best]}
const between=(body.L.waist+body.L.hips)/2,bump={points:[[between,8]]}
assert.ok(Math.abs(girthAt(bump,between)-girthAt({},between)-8)<2.5,'an added point lets the cut out where it sits')
assert.ok(Math.abs(girthAt(bump,body.L.waist)-girthAt({},body.L.waist))<.3&&Math.abs(girthAt(bump,body.L.hips)-girthAt({},body.L.hips))<.3,'and leaves the marks on either side alone')
assert.ok(C.buildGarment(body,{kind:'trousers',points:[[body.L.knee,10]]}).tubes[1].circ.some((v,r)=>v>C.buildGarment(body,{kind:'trousers'}).tubes[1].circ[r]+3),'trouser legs take added points too')
const columnsOf=design=>C.buildGarment(body,Object.assign({kind:'dress'},design)).tubes[0].splits.map(sp=>sp.column).sort((a,b)=>a-b)
assert.deepEqual(columnsOf({slit:20,slitRight:20,vent:20}),[0,18,54],'left seam, right seam and centre back seam can be unpicked')
const vented=C.buildGarment(body,{kind:'dress',vent:200}).tubes[0],ventFrom=vented.splits[0].from
assert.ok(vented.levels[ventFrom]<body.L.hips+4&&ventFrom<vented.rows.length-1,'a vent stops below the zipper')
assert.equal(C.buildGarment(body,{kind:'circle',slit:20,vent:20}).tubes[0].splits.length,0)
// Collar and lapels are pieces of their own: sewn on by one edge, free to lie on the jacket.
for(const front of ['closed','open'])for(const kind of ['jacket','coat']){
 const cloth=C.buildGarment(body,{kind,front}),names=cloth.strips.map(st=>st.name)
 assert.deepEqual(names,['collar','lapelR','lapelL'])
 const [collar,lapel]=cloth.strips
 assert.ok(collar.lines[0].every(i=>cloth.pinned[i]&&cloth.piece[i]===0)&&collar.lines[2].every(i=>!cloth.pinned[i]&&cloth.piece[i]===1),'the collar is sewn to the neckline')
 assert.equal(cloth.riders.length,2*lapel.lines[0].length)
 assert.ok(cloth.riders.every(r=>cloth.pinned[r.index]&&Math.abs(r.weights.reduce((a,b)=>a+b)-1)<1e-6&&r.four.every(i=>cloth.piece[i]===0)),'the fold of a lapel rides on the front of the jacket')
 const sim=C.createSim(cloth,body,C.FABRICS.tweed),far=(a,b)=>Math.hypot(cloth.pos[a*3]-cloth.pos[b*3],cloth.pos[a*3+1]-cloth.pos[b*3+1],cloth.pos[a*3+2]-cloth.pos[b*3+2])
 for(let f=0;f<90;f++)sim.step(1/60,6)
 assert.ok(finite(cloth.pos)&&sim.drift<25,kind+' '+front+' settles with its collar')
 for(const rider of cloth.riders)assert.ok(Math.min(...rider.four.map(i=>far(rider.index,i)))<4,'the fold of the lapel stays on the cloth it is sewn to')
 const edge=lapel.lines[2],fold=lapel.lines[0],mid=edge.length>>1
 assert.ok(far(edge[mid],fold[mid])>3&&far(edge[mid],fold[mid])<12,'the lapel keeps its width')
 const flat=C.patternPieces(cloth).filter(p=>p.kind==='outline')
 assert.deepEqual(flat.map(p=>p.name+p.count),['collar1','lapel2'])
 assert.ok(flat[0].width>30&&flat[0].height>3&&flat[0].height<9&&flat[1].height>15&&flat[1].width>4&&flat[1].width<12)
 assert.ok(cloth.seams.filter(sm=>sm.kind==='collar').length===3)
}
assert.equal(C.buildGarment(body,{kind:'dress'}).strips.length,0)
// Lengths as worn: hem against a landmark, sleeve against the wrist, shoulder width.
const lengths=C.fitLengths(posed.cloth,body)
assert.deepEqual(lengths.map(r=>r.key),['hem','sleeve','shoulder'])
assert.ok(lengths.every(r=>Number.isFinite(r.offset))&&typeof lengths[0].landmark==='string')
// Layers: the shell follows the outline of what is worn underneath, direction by direction, and never cuts into the body.
const under=C.buildGarment(body,{kind:'aline',flare:1,length:60}),shell=C.envelope([under],body,.5),BINS=shell.r.length/shell.n
assert.equal(C.envelope([],body),null)
assert.ok(shell.polar&&shell.n>10&&BINS===64&&finite(Array.from(shell.r))&&finite(Array.from(shell.reach)))
const ringAt=i=>body.torso.at(Math.min(body.torso.y1,Math.max(body.L.crotch,shell.y0+i*.5)))
let wider=0,inside=0
for(let i=0;i<shell.n;i++){const ring=ringAt(i);for(let a=0;a<BINS;a++){const t=(a/BINS-.5)*Math.PI*2,r=1/Math.hypot(Math.cos(t)/ring.rx,Math.sin(t)/ring.rz);if(shell.r[i*BINS+a]<r-1e-3)inside++;if(shell.r[i*BINS+a]>r+3)wider++}}
assert.ok(inside===0&&wider>BINS*3,'the shell is wider than the body where the skirt flares')
// A fold standing out in one direction shows in the shell in that direction only.
const folded=C.buildGarment(body,{kind:'aline',flare:1,length:60}),hemRow=folded.tubes[0].rows.at(-1),poke=hemRow[18]
folded.pos[poke*3]*=1.6;folded.pos[poke*3+2]*=1.6
const bumpy=C.envelope([folded],body,.5),level=Math.round((folded.pos[poke*3+1]-bumpy.y0)/.5),grew=[]
for(let a=0;a<BINS;a++)if(bumpy.r[level*BINS+a]>shell.r[level*BINS+a]+2)grew.push(a)
assert.ok(grew.length>0&&grew.length<BINS/3,'a fold raises the shell where it is, not all the way round')
const over=C.buildGarment(body,{kind:'coat'}),narrow=C.envelope([under],body,.5,over)
assert.ok(Array.from(narrow.r).every((v,i)=>v<=shell.r[i]+1e-4)&&Array.from(narrow.r).some((v,i)=>v<shell.r[i]-.5),'a narrower outer garment presses the layers in')
// Trouser legs stride with the legs: they stay out of the shell and pad the legs instead.
const slacks=C.buildGarment(body,{kind:'trousers'}),legs=C.envelope([slacks],body,.5)
assert.ok(legs.y0>body.L.crotch-6&&legs.legPad>.5&&legs.legPad<=6&&!shell.legPad,'trousers pad the legs')
// What pokes through the garment worn over it is found, so it can be left undrawn.
const jacket=C.buildGarment(body,{kind:'jacket'}),skirt=C.buildGarment(body,{kind:'circle'}),lid=C.cover(jacket,body),hidden=new Float32Array(skirt.n)
C.pokeThrough(skirt,body,[lid],hidden)
const jacketHem=Math.min(...jacket.tubes[0].rows.at(-1).map(i=>jacket.pos[i*3+1]))
let pokes=0,below=0
for(let i=0;i<skirt.n;i++){if(hidden[i]>0){pokes++;if(skirt.pos[i*3+1]<jacketHem-4)below++}}
assert.ok(pokes>20&&below===0,'a full skirt pokes through a jacket above its hem only')
assert.ok(C.pokeThrough(C.buildGarment(body,{kind:'pencil'}),body,[lid],new Float32Array(3000)).every(v=>v<=0),'a pencil skirt stays under the jacket')
const vee=C.buildGarment(body,{kind:'bodice'}),front=vee.tubes[0].rows[2][36],shown=C.pokeThrough(vee,body,[lid],new Float32Array(vee.n))
assert.ok(shown[front]<=0,'the top shows in the opening of the jacket')
const layered=C.createSim(over,body,C.FABRICS.wool,{shell});for(let f=0;f<6;f++)layered.step(1/60,4)
assert.ok(finite(over.pos))
// Self-collision finds contacts in a full skirt, between particles and against triangles, and can be switched off.
const full=C.createSim(C.buildGarment(body,{kind:'circle'}),body,C.FABRICS.silk)
let touched=0,faced=0;for(let f=0;f<150;f++){full.step(1/60,4);touched=Math.max(touched,full.contacts);faced=Math.max(faced,full.faceContacts)}
assert.ok(touched>0&&faced>0&&finite(full.cloth.pos),'folds of a full skirt touch each other')
const plain=C.createSim(C.buildGarment(body,{kind:'circle'}),body,C.FABRICS.wool,{selfCollide:false});for(let f=0;f<20;f++)plain.step(1/60,4)
assert.equal(plain.contacts+plain.faceContacts,0)
// A particle pressed slowly against a sheet of the same garment pushes the sheet ahead of it instead of passing through.
const pressed=selfFaces=>{
 const cloth=C.buildGarment(body,{kind:'aline',flare:1,length:70}),sim=C.createSim(cloth,body,C.FABRICS.silk,{selfFaces}),rows=cloth.tubes[0].rows,p=cloth.pos
 for(let f=0;f<70;f++)sim.step(1/60,6)
 const i=rows.at(-2)[30],a=rows.at(-2)[40],b=rows.at(-2)[41],c=rows.at(-1)[40]
 const normal=()=>{const u=[0,1,2].map(d=>p[b*3+d]-p[a*3+d]),v=[0,1,2].map(d=>p[c*3+d]-p[a*3+d]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],len=Math.hypot(...n);return n.map(x=>x/len)}
 const height=()=>{const n=normal();return [0,1,2].reduce((sum,d)=>sum+(p[i*3+d]-p[a*3+d])*n[d],0)}
 const n=normal(),centre=[0,1,2].map(d=>(p[a*3+d]+p[b*3+d]+p[c*3+d])/3),at=h=>({index:i,x:centre[0]+n[0]*h,y:centre[1]+n[1]*h,z:centre[2]+n[2]*h})
 for(let f=0;f<8;f++){sim.grab=at(1.2);sim.step(1/60,6)}
 const start=height()
 for(let f=0;f<=30;f++){sim.grab=at(1.2-2.4*f/30);sim.step(1/60,6)}
 return {start,end:height(),finite:finite(p)}
}
const held=pressed(true)
assert.ok(held.start>.5&&held.finite)
assert.ok(held.end>0,'the triangle gives way instead of letting the particle through')
// Rest is judged by where the cloth gets to, not by how it trembles on the spot.
const still=C.createSim(C.buildGarment(body,{kind:'pencil'}),body,C.FABRICS.wool);for(let f=0;f<120;f++){still.calming=f>60?3:1;still.step(1/60,6)}
assert.ok(still.drift<3&&still.motion<.5&&still.drift<=still.speed+1e-6,'a pencil skirt comes to rest')
`,{assert,Float32Array,Uint32Array,Uint8Array,Int8Array,Int32Array})
assert.ok(html.includes('drape-core.js'))
assert.ok(fs.readFileSync('dist/scan-workbench.js','utf8').includes('drape-stage'))
console.log('3D fitting core passed')

// Fitting-room dictionaries: one script per language, covering every label of the photo tool and the 3D tool.
{
  const codes=fs.readFileSync('src/data/languages.txt','utf8').trim().split('\n').map(line=>line.split('|')[0]).filter(code=>!['zh','en'].includes(code))
  const used=new Map(),add=(key,zh,en)=>{if(used.has(key))assert.equal(used.get(key).zh,zh,'one key, one Chinese text: '+key);else used.set(key,{zh,en})}
  const lit="'((?:[^'\\\\]|\\\\.)*)'",call=new RegExp("\\btext\\(\\s*"+lit+"\\s*,\\s*"+lit+"\\s*(?:,\\s*"+lit+"\\s*)?\\)",'g'),un=value=>value.replace(/\\'/g,"'")
  for(const file of ['scan-workbench-entry.js','drape-studio.js'])for(const m of fs.readFileSync('src/scan/'+file,'utf8').matchAll(call))add(un(m[3]||m[2]),un(m[1]),un(m[2]))
  const box={};vm.runInNewContext(fs.readFileSync('dist/drape-core.js','utf8'),box)
  for(const group of [box.DrapeCore.GARMENTS,box.DrapeCore.FABRICS])for(const item of Object.values(group))add(item.en,item.zh,item.en)
  for(const item of Object.values(JSON.parse(fs.readFileSync('src/data/design-advice.json','utf8'))))item.en.forEach((en,i)=>add(en,item.zh[i],en))
  assert.ok(used.size>200,'labels of both tools are found in their sources')
  const rows=fs.readFileSync('src/data/tool-i18n/source.tsv','utf8').replace(/\n$/,'').split('\n').map(line=>line.split('\t'))
  assert.equal(new Set(rows.map(row=>row[0])).size,rows.length,'keys are unique')
  for(const [key,zh,en] of rows){assert.ok(used.has(key),'listed but not used: '+key);assert.equal(used.get(key).zh,zh,key);assert.equal(used.get(key).en,en,key)}
  for(const key of used.keys())assert.ok(rows.some(row=>row[0]===key),'used but not listed: '+key)
  const files=fs.readdirSync('dist/tool-i18n').filter(name=>name.endsWith('.js'))
  assert.deepEqual(files.map(name=>name.slice(0,-3)).sort(),codes.slice().sort())
  const marks=value=>(value.match(/\{\d\}/g)||[]).sort().join('')
  for(const code of codes){
    const page={};vm.runInNewContext(fs.readFileSync('dist/tool-i18n/'+code+'.js','utf8'),page)
    const words=page.ToolWords[code]
    assert.equal(Object.keys(words).length,rows.length,code+' is complete')
    for(const [key,,en] of rows){
      const value=words[key]
      assert.ok(typeof value==='string'&&value.trim()===value&&value&&!/[<>&"\\`\t]/.test(value),code+': '+key)
      assert.equal(marks(value),marks(en),code+' keeps the placeholders of '+key)
    }
  }
  // Pose names are translated too, and scripts other than Latin do not fall back to English anywhere.
  const wordsOf=code=>{const page={};vm.runInNewContext(fs.readFileSync('dist/tool-i18n/'+code+'.js','utf8'),page);return page.ToolWords[code]}
  for(const code of codes){const words=wordsOf(code);assert.ok(!Object.values(words).some(value=>/\b[AT]-pose\b/.test(value)),code+' translates the pose names')}
  for(const code of ['ja','ko','ru','ar','he','hi','th','el','yue']){
    const words=wordsOf(code)
    for(const key of ['A-pose','T-pose','Front view','Waist','Collar','Sewing tool'])assert.notEqual(words[key],rows.find(row=>row[0]===key)[2],code+' translates '+key)
    assert.ok(rows.filter(([key,,en])=>words[key]===en&&/[a-z]{4}/.test(en)).length<3,code+' has no untranslated lines')
  }
  assert.ok(!fs.existsSync('dist/drape-i18n'))
  console.log('Fitting-room dictionaries passed: '+codes.length+' languages, '+rows.length+' labels')
}

const fs=require('node:fs'), assert=require('node:assert/strict'),vm=require('node:vm')
const context={assert}
vm.runInNewContext(['content','fig','studio'].map(n=>fs.readFileSync('dist/'+n+'.js','utf8')).join('\n')+`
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
`,context)
console.log('Content, geometry, empty images and profile rules passed.')
const dict=['content','languages','technical','i18n'].map(n=>fs.readFileSync('dist/'+n+'.js','utf8')).join('\n')
let codes=vm.runInNewContext(dict+';[...Ls.keys()]',{URLSearchParams,location:{search:''},document:{documentElement:{}}})
assert.equal(codes.length,50)
for(const code of codes){
 vm.runInNewContext(dict+`
 assert.equal(lang,code)
 if(extra){assert.equal(L.length,35);assert.ok(L.every(Boolean));assert.equal(tr('','Waist'),L[21]);assert.equal(translatedAtlas()[7][0],L[17])}
 if(tech){assert.equal(tech.length,32);assert.equal(book.length,34);assert.equal(look.length,52);assert.ok(tech.every(Boolean))}
 `,{assert,code,URLSearchParams,location:{search:'?lang='+code},document:{documentElement:{}}})
}
console.log('50 locales passed')

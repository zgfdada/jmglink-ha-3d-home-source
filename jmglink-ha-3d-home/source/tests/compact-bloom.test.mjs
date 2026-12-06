import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Vector2} from 'three';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';

test('实际泛光合成屏蔽三层远距离模糊，保留灯旁短距离光晕',()=>{
 const src=readFileSync(new URL('../apps/web/src/components/scene-lighting-effects.jsx',import.meta.url),'utf8');
 const setup=src.match(/bloom\.radius=0;[\s\S]*?bloom\.compositeMaterial\.uniforms\.bloomTintColors\.value\.forEach\([^;]+;/)?.[0];
 assert.ok(setup);
 const bloom=new UnrealBloomPass(new Vector2(32,32),.34,.5,1);
 new Function('bloom',setup)(bloom);
 const {bloomFactors,bloomTintColors}=bloom.compositeMaterial.uniforms;
 for(const radius of [0,.5,1]){
  const weights=bloomFactors.value.map((factor,i)=>bloom.strength*((1-radius)*factor+radius*(2-factor))*bloomTintColors.value[i].x);
  assert.ok(weights[0]>0);assert.ok(weights[1]>0&&weights[1]<weights[0]);
  assert.deepEqual(weights.slice(2),[0,0,0],'大范围分量不能被radius插值重新打开');
 }
 assert.equal(bloom.threshold,1);bloom.dispose();
});

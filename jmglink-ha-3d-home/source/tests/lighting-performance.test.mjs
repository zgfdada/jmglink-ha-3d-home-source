import test from 'node:test';
import assert from 'node:assert/strict';
import {createLightingUniformCache,createLightingWarmup,lightingCompileView} from '../apps/web/src/domain/lighting-performance.js';

test('同一绘制共享光源参数，下一帧或另一楼层数据立即失效；纹理和物体矩阵不缓存',()=>{
 const calls={};const map=Object.fromEntries(['physicalWalls','spotLights','spotLightMatrix','modelMatrix','spotShadowMap'].map(k=>[k,{setValue(){calls[k]=(calls[k]||0)+1;}}]));
 const originals=Object.fromEntries(Object.entries(map).map(([k,v])=>[k,v.setValue]));
 const renderer={info:{render:{frame:1},programs:[{isReady:()=>true,getUniforms:()=>({map})}]}};
 const cache=createLightingUniformCache(renderer);cache.refresh();cache.refresh();const value=[];
 for(let i=0;i<100;i++)for(const u of Object.values(map))u.setValue(null,value);
 assert.deepEqual(calls,{physicalWalls:1,spotLights:1,spotLightMatrix:1,modelMatrix:100,spotShadowMap:100});
 renderer.info.render.frame++;map.spotLights.setValue(null,value);map.spotLightMatrix.setValue(null,value);map.physicalWalls.setValue(null,value);
 assert.equal(calls.spotLights,2);assert.equal(calls.physicalWalls,1);
 map.physicalWalls.setValue(null,[]);assert.equal(calls.physicalWalls,2);
 cache.dispose();for(const [k,v]of Object.entries(map))assert.equal(v.setValue,originals[k]);
});

test('编译未完成时继续旧布局，不同步读 uniforms；完成后同容量开关不重编译',()=>{
 let done=false,compiles=0,reads=0;const p={isReady:()=>done,getUniforms(){reads++;throw Error('must not synchronously wait')}};
 const renderer={extensions:{has:()=>true},info:{programs:[p]}};
 const warm=createLightingWarmup(renderer),compile=()=>{compiles++;};
 assert.equal(warm.prepare('16:8',compile),false);
 assert.equal(warm.prepare('16:8',compile),false);assert.equal(compiles,1);assert.equal(reads,0);
 done=true;assert.equal(warm.prepare('16:8',compile),true);
 assert.equal(warm.prepare('16:8',compile),true);assert.equal(compiles,1);
 assert.equal(warm.prepare('32:8',compile),true);assert.equal(compiles,2);
});

test('未就绪程序不安装缓存，缺少并行编译扩展时正常回退',()=>{
 const renderer={extensions:{has:()=>false},info:{programs:[{isReady:()=>false,getUniforms(){throw Error('pending')}}]}};
 const cache=createLightingUniformCache(renderer);cache.refresh();cache.dispose();
 assert.equal(createLightingWarmup(renderer).prepare('16',()=>{throw Error('no async support')}),true);
});

test('预编译按已验证的程序键去重，不搬动场景物体；未知材质保留',()=>{
 const nodes=Array.from({length:200},()=>({isMesh:true,material:{},parent:{}}));
 const properties=new Map(nodes.map((n,i)=>[n.material,i<198?{currentProgram:{cacheKey:'shader-'+i%2}}:{}]));
 const renderer={properties:{get:m=>properties.get(m)}};
 const view=lightingCompileView({traverseVisible:fn=>nodes.forEach(fn)},renderer),visited=[];
 view.traverse(n=>visited.push(n));assert.equal(visited.length,4);
 assert.ok(visited.every(n=>nodes.includes(n)&&n.parent));
 let lights=0;view.traverseVisible(()=>lights++);assert.equal(lights,0,'光源只从真实目标场景收集一次');
});

test('同一帧切换相机或场景时重新上传光源，释放后可以重新安装',()=>{
 const calls=[];const uniform={setValue(_gl,value){calls.push(value)}};
 const direct=()=>{};const renderer={renderBufferDirect:direct,info:{render:{frame:1},programs:[{isReady:()=>true,getUniforms:()=>({map:{spotLights:uniform}})}]}};
 const cache=createLightingUniformCache(renderer),value=[],camera={},scene={};cache.refresh();
 renderer.renderBufferDirect(camera,scene);uniform.setValue(null,value);uniform.setValue(null,value);
 renderer.renderBufferDirect({},scene);uniform.setValue(null,value);
 renderer.renderBufferDirect(camera,{});uniform.setValue(null,value);assert.equal(calls.length,3);
 cache.dispose();assert.equal(renderer.renderBufferDirect,direct);cache.refresh();uniform.setValue(null,value);assert.equal(calls.length,4);cache.dispose();
});

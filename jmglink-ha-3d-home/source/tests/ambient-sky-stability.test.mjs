import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source=await readFile(new URL('../apps/web/src/app/home-view.js',import.meta.url),'utf8');

test('环境预览更新引发父组件重绘时，实时日月数据保持引用稳定；时钟或北向变化仍刷新',()=>{
  // Execute the actual parent memo and the actual prop expression, so an inline
  // allocating call in the prop reproduces the preview -> parent -> preview loop.
  const declaration=source.match(/^\s*liveSky = (.+),$/m)?.[1];
  const prop=source.match(/solarEntities:([^,]+), solarClock:liveClock/)?.[1];
  assert.ok(declaration&&prop,'实时预览数据由稳定快照传入');
  const render=new Function('l','homeSkyAt','s','liveClock','location','northAngle',`const liveSky=${declaration};return ${prop}`);
  let previous, result,calls=0;
  const hooks={useMemo(fn,deps){
    if(!previous||deps.some((value,i)=>!Object.is(value,previous[i]))){result=fn();previous=deps}
    return result;
  }};
  const compute=()=>{calls++;return {entities:{sun:{}}}};
  const entities={},location={latitude:30,longitude:120};
  const first=render(hooks,compute,entities,100,location,0);
  for(let i=0;i<20;i++)assert.equal(render(hooks,compute,entities,100,location,0),first);
  assert.equal(calls,1);
  const next=render(hooks,compute,entities,101,location,0);assert.notEqual(next,first);
  assert.notEqual(render(hooks,compute,entities,101,location,20),next);
  assert.equal(calls,3);
});

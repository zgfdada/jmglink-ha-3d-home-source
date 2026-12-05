import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'acorn';

test('关闭原生设备面板时不创建实体列表 DOM，避免隐藏 2000 多行继续布局',()=>{
 const source=readFileSync(new URL('../apps/web/src/app/home-view.js',import.meta.url),'utf8');
 const ast=parse(source,{ecmaVersion:'latest',sourceType:'module'});
 const parents=new Map(),stack=[ast];let aside;
 while(stack.length){const n=stack.pop();for(const v of Object.values(n))if(v&&typeof v==='object')for(const c of Array.isArray(v)?v:[v])if(c?.type){parents.set(c,n);stack.push(c);}
  if(n.type==='CallExpression'&&n.arguments[0]?.value==='aside'&&source.slice(n.start,n.end).includes('home-sidebar ${Ve'))aside=n;
 }
 assert.ok(aside);const parent=parents.get(aside);
 assert.equal(parent.type,'LogicalExpression','面板应该按打开状态挂载，而不只用 CSS 隐藏');
 assert.equal(source.slice(parent.left.start,parent.left.end),'Ve');
 assert.match(source,/if\s*\(!Ve\)\s*return\s*\[\]/,'隐藏状态不计算全部实体的分组');
});

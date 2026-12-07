import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

// Bundle just the development-centre library. Loading the layout editor first
// used to mask its missing cabinet swatch stylesheet.
const entry = new URL('../apps/web/src/app/device-development-center/texture-library.jsx', import.meta.url);
const {outputFiles} = await build({entryPoints:[fileURLToPath(entry)], bundle:true,
  format:'esm', platform:'node', outdir:'unused', write:false, logLevel:'silent'});
const css = outputFiles.find(f=>f.path.endsWith('.css')).text;
const js = outputFiles.find(f=>f.path.endsWith('.js'));
const {TextureCard,stockTextures,filterTextureRows,TEXTURE_LIBRARIES} = await import('data:text/javascript;base64,'+Buffer.from(js.contents).toString('base64'));

test('opening the cabinet library directly loads the finish colour and grain rules',()=>{
  assert.match(css,/background-color:\s*var\(--cabinet-sample-color/);
  for (const motif of ['oak','walnut','fluted','shaker','satin','brushed-metal','moulded']) {
    assert.ok(css.includes('[data-motif='+motif+']'),motif);
  }
});

function buttons(node) {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!node?.props) return [];
  return node.type==='button'?[node]:buttons(node.props.children);
}
for (const kind of ['cabinet_texture','floor_texture','surface_texture']) {
  test(kind+' opens edit and delete for both built-in and imported cards',()=>{
    for (const builtin of [true,false]) {
      const texture={id:'example',kind,name:'浅橡',builtin};
      const called=[];
      const tree=TextureCard({texture,materialLabel:'木纹',onAction:action=>called.push(action)});
      const actions=buttons(tree);
      assert.deepEqual(actions.map(b=>b.props.children),builtin?['编辑','删除']:['编辑','删除','上传']);
      for(const action of actions)action.props.onClick();
      assert.deepEqual(called.map(event=>event.action),builtin?['edit','remove']:['edit','remove','share']);
      assert.ok(called.every(event=>event.texture===texture));
    }
  });
}


test('unified library keeps legacy built-in ids and emits each floor style once',()=>{
  assert.deepEqual(TEXTURE_LIBRARIES,{surface_texture:'饰面纹理库'});
  const stock=stockTextures();
  assert.equal(new Set(stock.map(t=>t.id)).size,stock.length);
  assert.ok(stock.some(t=>t.id==='builtin:cabinet_texture:matte:minimalist'));
  assert.ok(stock.some(t=>t.id==='builtin:floor_texture:wood:natural'));
  for(const material of ['paint','cloth','metal','glass','lacquer']) {
    assert.ok(stock.some(t=>t.kind==='surface_texture'&&t.material===material),material);
  }
});

test('material filtering preserves legacy identity, image, name and tint preferences',()=>{
  const texture={id:'legacy',kind:'cabinet_texture',material:'matte',name:'原名',imageUrl:'unchanged.png'};
  const library={textures:[texture,{id:'floor',kind:'floor_texture',material:'wood',name:'旧木纹'},
    {id:'surface',kind:'surface_texture',material:'paint',name:'新漆面'}],preferences:{legacy:{name:'重命名',tint:'#123456'}}};
  const rows=filterTextureRows(library,[],'paint');
  assert.deepEqual(rows.map(t=>t.id),['legacy','surface']);
  assert.deepEqual(rows[0],{...texture,name:'重命名',originalName:'原名',tint:'#123456'});
  assert.equal(filterTextureRows(library,[],'paint','重命名').length,1);
  library.preferences.legacy.hidden=true;
  assert.deepEqual(filterTextureRows(library,[],'paint').map(t=>t.id),['surface']);
});

 test('upload uses the same button typography and blue primary action',()=>{
  const actions=buttons(TextureCard({texture:{id:'local',name:'test'},materialLabel:'陶瓷',onAction(){},uploading:true}));
  assert.equal(actions[2].props.className,'primary');
  assert.equal(actions[2].props.disabled,true);
  assert.match(css,/flex-wrap: nowrap/);
 });

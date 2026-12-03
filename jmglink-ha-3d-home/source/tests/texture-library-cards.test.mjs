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
const {TextureCard} = await import('data:text/javascript;base64,'+Buffer.from(js.contents).toString('base64'));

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
for (const kind of ['cabinet_texture','floor_texture']) {
  test(kind+' opens edit and delete for both built-in and imported cards',()=>{
    for (const builtin of [true,false]) {
      const texture={id:'example',kind,name:'浅橡',builtin};
      const called=[];
      const tree=TextureCard({texture,materialLabel:'木纹',onAction:action=>called.push(action)});
      const actions=buttons(tree);
      assert.deepEqual(actions.map(b=>b.props.children),builtin?['编辑','删除']:['编辑','删除','上传到资源中心']);
      for(const action of actions)action.props.onClick();
      assert.deepEqual(called.map(event=>event.action),builtin?['edit','remove']:['edit','remove','share']);
      assert.ok(called.every(event=>event.texture===texture));
    }
  });
}

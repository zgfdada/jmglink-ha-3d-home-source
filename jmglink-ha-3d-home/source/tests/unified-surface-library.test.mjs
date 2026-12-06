import test from 'node:test';
import assert from 'node:assert/strict';
import * as preferences from '../packages/schema/src/texture-preferences.js';

test('surface swatches retain old floor keys and use independent simple family preferences', () => {
  assert.equal(typeof preferences.surfaceTexturePreference, 'function');
  const saved = {'builtin:floor_texture:wood:natural':{tint:'#aabbcc'}, 'builtin:surface_texture:paint:smooth':{tint:'#123456'}};
  assert.equal(preferences.surfaceTexturePreference({texture:'wood/natural'}, saved).tint, '#aabbcc');
  assert.equal(preferences.surfaceTexturePreference({texture:'paint/smooth'}, saved).tint, '#123456');
});


test('all material categories normalize imported cabinet finishes without migrating legacy matte', async () => {
  const {SURFACE_MATERIALS, normalizeSurfaceMaterial} = await import('../packages/schema/src/surface-materials.js');
  const {normalizeCabinetFinishes} = await import('../packages/schema/src/cabinet-finishes.js');
  assert.deepEqual(SURFACE_MATERIALS.map(item=>item.id).sort(), ['wood','ceramic','stone','terrazzo','selfLeveling','paint','lacquer','cloth','metal','glass'].sort());
  for (const material of [...SURFACE_MATERIALS.map(item=>item.id), 'matte']) {
    const body = {material,textureId:'tex-'+'a'.repeat(64),color:'#123456'};
    assert.deepEqual(normalizeCabinetFinishes({body}).body,body);
  }
  assert.equal(normalizeSurfaceMaterial('matte'),'paint');
});

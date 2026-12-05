import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {polishedFloorSurface} from '../apps/web/src/domain/polished-floor.js';
import {normalizeFloorplanProject,sampleProject} from '../packages/schema/src/index.js';

test('亮面地砖沿用已支持的材质粗糙度，保存后仍是亮面且不把柔光强行改亮',()=>{
 const project=structuredClone(sampleProject);project.materials.push({id:'ivory-tile',name:'米白亮面地砖',color:'#f4efe5',roughness:.12,metalness:0});
 const room=project.floors[0].rooms[0];room.floorMaterialId='ivory-tile';
 const normalized=normalizeFloorplanProject(project),saved=normalized.floors[0].rooms[0];
 const surface=polishedFloorSurface(normalized,saved);
 assert.equal(surface.roughness,.12);assert.ok(surface.clearcoat>.5);assert.ok(surface.clearcoatRoughness<.15);assert.equal(surface.metalness,0);
 assert.equal(polishedFloorSurface({materials:[{id:'soft',roughness:.7}]},{floorMaterialId:'soft'}),null);
 assert.equal(polishedFloorSurface({materials:[]},{}),null);
});
test('开灯不再叠整房 Basic 色层，也不把房间状态传给地面颜色或自发光',()=>{
 const source=readFileSync(new URL('../apps/web/src/app/scene.js',import.meta.url),'utf8');
 const floor=source.slice(source.indexOf('function Rn('),source.indexOf('const FurnitureColorOverride'));
 assert.doesNotMatch(floor,/lit:\s*l|lightColor:\s*f|lightLevel:\s*u/);
 assert.doesNotMatch(source,/color:\s*Z.color,\s*opacity:\s*Z.opacity/);
 assert.doesNotMatch(floor,/emissiveIntensity:/);
});
test('卡通与原色视图均在明确指定亮面材质时使用物理材质，保留纹理和照明',()=>{
 const source=readFileSync(new URL('../apps/web/src/app/scene.js',import.meta.url),'utf8');
 assert.match(source,/const polishedSurface = polishedFloorSurface\(s, e\)/);
 assert.match(source,/polishedSurface\s*\? t.jsx\("meshPhysicalMaterial",\s*\{[^}]*\.\.\.polishedSurface[^}]*children: floorMap/s);
});

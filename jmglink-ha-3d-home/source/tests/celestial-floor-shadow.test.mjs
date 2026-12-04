import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parse} from 'acorn';
import {MeshStandardMaterial,MeshBasicMaterial} from 'three';
const source=await readFile(new URL('../apps/web/src/app/scene.js',import.meta.url),'utf8');
const ast=parse(source,{sourceType:'module',ecmaVersion:'latest'});
function find(node,predicate){
  if(!node||typeof node!=='object')return;
  if(predicate(node))return node;
  for(const value of Object.values(node)){
    for(const child of Array.isArray(value)?value:[value]){
      const found=find(child,predicate);if(found)return found;
    }
  }
}
test('实际原色地面材质保留底色和纹理，同时支持定向光和阴影',()=>{
  const floor=ast.body.find(node=>node.type==='FunctionDeclaration'&&node.id.name==='Rn');
  const branch=find(floor,node=>node.type==='ConditionalExpression'&&node.test.name==='original');
  const render=new Function('t','a','c','tile','surfaceColor','E','style','Te','s','e','floorMap','materialKey',`return ${source.slice(branch.consequent.start,branch.consequent.end)}`);
  const t={jsx:(type,props)=>({type,props})};
  for(const tile of [null,{roughness:.65}]){
    const map={texture:'existing'};
    const element=render(t,false,false,tile,'#ffffff','#777777',{},()=> '#c9a675',{}, {floorMaterialId:'wood'},map,'existing');
    const Material=element.type==='meshStandardMaterial'?MeshStandardMaterial:MeshBasicMaterial;
    const material=new Material();
    assert.equal(material.isMeshStandardMaterial,true,'原色地面必须参与照明和阴影计算');
    assert.equal(element.props.color,tile?'#ffffff':'#c9a675');
    assert.equal(element.props.children,map,'原纹理仍然保留');
    assert.equal(element.props.emissive,undefined,'不使用自发光覆盖阴影');
    material.dispose();
  }
});
test('月光和日光均完整遵循用户的阴影强度滑块',()=>{
  const property=find(ast,node=>node.type==='Property'&&node.key.value==='shadow-intensity');
  const evaluate=new Function('normalizeShadowIntensity','shadowIntensity','moonActive',`return ${source.slice(property.value.start,property.value.end)}`);
  for(const intensity of [0,.5,1])for(const moon of [false,true])assert.equal(evaluate(value=>value,intensity,moon),intensity);
});

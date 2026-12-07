import test from 'node:test';
import assert from 'node:assert/strict';
import {OutputShader} from 'three/addons/shaders/OutputShader.js';
import {transparentOutputShader} from '../apps/web/src/domain/transparent-output.js';

test('实际输出 shader 在色彩转换两侧处理预乘透明度，不改变 alpha',()=>{
  const shader=transparentOutputShader(OutputShader.fragmentShader);
  const decode=shader.indexOf('gl_FragColor.rgb /= coverage');
  const tone=shader.indexOf('LinearToneMapping( gl_FragColor.rgb )');
  const srgb=shader.indexOf('sRGBTransferOETF( gl_FragColor )');
  const encode=shader.indexOf('gl_FragColor.rgb *= coverage');
  assert.ok(decode<tone && tone<srgb && srgb<encode);
  assert.ok(encode<shader.lastIndexOf('}'));
  assert.equal((shader.match(/gl_FragColor\.a\s*=/g)??[]).length,0);
  assert.throws(()=>transparentOutputShader('void main() {}'));
});

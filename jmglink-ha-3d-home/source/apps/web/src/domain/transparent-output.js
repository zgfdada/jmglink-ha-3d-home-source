// The HDR scene target contains premultiplied RGB. Nonlinear tone mapping and
// sRGB conversion must run on straight RGB, then restore coverage for the
// browser's premultiplied transparent canvas. Opaque floors stay unchanged.
export function transparentOutputShader(source) {
  const sample = 'gl_FragColor = texture2D( tDiffuse, vUv );';
  if (!source.includes(sample)) throw new Error('Unsupported output shader');
  const decoded = source.replace(sample, `${sample}
    float coverage = gl_FragColor.a;
    if (coverage > 0.00001) gl_FragColor.rgb /= coverage;`);
  const end = decoded.lastIndexOf('}');
  return decoded.slice(0, end) + `
    if (coverage > 0.00001) gl_FragColor.rgb *= coverage;
  ` + decoded.slice(end);
}

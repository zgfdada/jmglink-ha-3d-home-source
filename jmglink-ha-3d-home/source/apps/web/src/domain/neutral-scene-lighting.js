// One white-balance and energy baseline for the editor and original home view.
// Home still supplies its actual daylight level; material colors stay untouched.
export function neutralSceneLighting(daylight=1) {
 const level=Number.isFinite(daylight)?Math.max(0,Math.min(1,daylight)):1;
 const ambientScale=.22+level*.78,directScale=.1+level*.9;
 return {
  ambientColor:'#ffffff',hemisphereColors:['#ffffff','#aaaaaa'],
  ambientIntensity:.76*ambientScale,hemisphereIntensity:1.2*ambientScale,
  sunIntensity:1.8*directScale,
 };
}

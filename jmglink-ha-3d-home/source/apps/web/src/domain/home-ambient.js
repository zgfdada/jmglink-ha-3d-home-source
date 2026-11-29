import {resolveDaylight} from '../../../../packages/schema/src/daylight.js';

export function homeAmbientState(ambient, entities, clock) {
  if (ambient.automatic) return resolveDaylight(entities, clock);
  return {daylight: ambient.manual, theme: ambient.manual < .4 ? 'night' : 'day'};
}

export function homeSceneBackground(lightLevel) {
  const stops=[[16,29,47,35,57,80],[242,190,151,179,166,173],[219,217,207,207,209,201]];
  const x=Math.max(0,Math.min(1,lightLevel));
  const a=x<=.35?stops[0]:stops[1],b=x<=.35?stops[1]:stops[2],t=x<=.35?x/.35:(x-.35)/.65;
  const v=a.map((n,i)=>Math.round(n+(b[i]-n)*t));
  return `radial-gradient(ellipse at 80% 8%,rgba(255,215,159,${Math.max(0,1-Math.abs(x-.35)/.35)*.55}),transparent 65%),linear-gradient(145deg,rgb(${v.slice(0,3)}),rgb(${v.slice(3)}))`;
}

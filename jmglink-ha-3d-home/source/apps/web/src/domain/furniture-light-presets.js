export const fillPeriods=['night','dusk','day'];
export function fillPeriod(level){return level<.175?'night':level<.675?'dusk':'day';}
export function normalizeFill(value,legacy=26){
  const valid=n=>Number.isFinite(n)?Math.max(0,Math.min(45,Math.round(n))):26;
  return Object.fromEntries(fillPeriods.map(key=>[key,valid(value?.[key]??legacy)]));
}

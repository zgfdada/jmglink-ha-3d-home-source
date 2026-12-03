const rad = Math.PI / 180;
const minuteMs = 60000;
export const beijingOffset = 8 * 3600000;
export const skyDay = time => Math.floor((time + beijingOffset) / 86400000) * 86400000 - beijingOffset;

export function skyLocation(entities) {
  const {latitude, longitude} = entities?.['zone.home']?.attributes ?? {};
  if (Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180) {
    return {latitude, longitude, label:'家庭位置'};
  }
  return {latitude:30, longitude:120.58, label:'绍兴示例位置'};
}

export function skyPositions(time, {latitude, longitude}) {
  const days = time / 86400000 - 10957.5;
  const obliquity = 23.4397 * rad;
  const anomaly = (357.5291 + .98560028 * days) * rad;
  const solarLongitude = anomaly + (1.9148*Math.sin(anomaly) + .02*Math.sin(2*anomaly) + .0003*Math.sin(3*anomaly) + 282.9372)*rad;
  function horizontal(lon, lat) {
    const ra = Math.atan2(Math.sin(lon)*Math.cos(obliquity)-Math.tan(lat)*Math.sin(obliquity), Math.cos(lon));
    const dec = Math.asin(Math.sin(lat)*Math.cos(obliquity)+Math.cos(lat)*Math.sin(obliquity)*Math.sin(lon));
    const hour = (280.16 + 360.9856235*days + longitude)*rad - ra;
    const azimuth = (Math.atan2(Math.sin(hour), Math.cos(hour)*Math.sin(latitude*rad)-Math.tan(dec)*Math.cos(latitude*rad))/rad + 180) % 360;
    const elevation = Math.asin(Math.sin(latitude*rad)*Math.sin(dec)+Math.cos(latitude*rad)*Math.cos(dec)*Math.cos(hour))/rad;
    return {azimuth, elevation};
  }
  const meanLongitude = (218.316 + 13.176396*days)*rad;
  const lunarAnomaly = (134.963 + 13.064993*days)*rad;
  const argument = (93.272 + 13.22935*days)*rad;
  const separation = meanLongitude - solarLongitude;
  const lunarLongitude = meanLongitude + rad*(6.289*Math.sin(lunarAnomaly) + 1.274*Math.sin(2*separation-lunarAnomaly) + .658*Math.sin(2*separation) + .214*Math.sin(2*lunarAnomaly) - .186*Math.sin(anomaly));
  const lunarLatitude = 5.128*rad*Math.sin(argument);
  const elongation = lunarLongitude-solarLongitude;
  return [
    horizontal(solarLongitude,0),
    {...horizontal(lunarLongitude,lunarLatitude), lit:(1-Math.cos(elongation)*Math.cos(lunarLatitude))/2, waxing:Math.sin(elongation)>=0}
  ];
}

export function skyTracks(day, location) {
  const tracks = [[],[]];
  for(let minute=0;minute<1440;minute+=2) {
    skyPositions(day+minute*minuteMs,location).forEach((body,index)=>{
      if(body.elevation>=0) tracks[index].push({...body,minute});
    });
  }
  return tracks;
}

export function skyVector(body,north=0) {
  const az=(body.azimuth+north)*rad, alt=body.elevation*rad;
  return [Math.sin(az)*Math.cos(alt), Math.sin(alt), -Math.cos(az)*Math.cos(alt)];
}

export function phaseName({lit,waxing}) {
  if(lit<.01)return '新月';
  if(lit>.99)return '满月';
  if(Math.abs(lit-.5)<.04)return waxing?'上弦月':'下弦月';
  if(lit<.5)return waxing?'蛾眉月':'残月';
  return waxing?'盈凸月':'亏凸月';
}

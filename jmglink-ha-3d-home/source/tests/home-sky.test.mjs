import test from 'node:test';
import assert from 'node:assert/strict';
import {skyDay,skyLocation,skyPositions,skyTracks,skyVector,phaseName} from '../apps/web/src/domain/home-sky.js';

const location=skyLocation({});
test('北京时间午夜切换轨迹日，家庭位置优先于绍兴示例',()=>{
  assert.equal(new Date(skyDay(Date.parse('2026-12-02T16:00Z'))).toISOString(),'2026-12-02T16:00:00.000Z');
  assert.equal(new Date(skyDay(Date.parse('2026-12-02T15:59Z'))).toISOString(),'2026-12-01T16:00:00.000Z');
  assert.equal(skyLocation({'zone.home':{attributes:{latitude:0,longitude:0}}}).latitude,0);
  assert.equal(skyLocation({'zone.home':{attributes:{latitude:91,longitude:0}}}).label,'绍兴示例位置');
});
test('朔望及上下弦的亮面比例与盈亏方向',()=>{
  for(const [stamp,name,illumination] of [
    ['2024-04-08T18:21Z','新月',0],['2024-04-15T19:13Z','上弦月',.5],
    ['2024-03-25T07:00Z','满月',1],['2024-04-02T03:15Z','下弦月',.5]
  ]){
    const moon=skyPositions(Date.parse(stamp),location)[1];
    assert.equal(phaseName(moon),name);
    assert.ok(Math.abs(moon.lit-illumination)<.03);
  }
});
test('日月弧按同一时刻的位置采样且仅包含地平线上方的部分',()=>{
  const day=skyDay(Date.parse('2026-12-03T12:00+08:00'));
  skyTracks(day,location).forEach((track,index)=>{
    assert.ok(track.length>100);
    for(const {minute,elevation,azimuth} of track){
      const body=skyPositions(day+minute*60000,location)[index];
      assert.equal(elevation,body.elevation);assert.equal(azimuth,body.azimuth);
      assert.ok(elevation>=0);
      assert.ok(Math.abs(Math.hypot(...skyVector(body,62))-1)<1e-10);
    }
  });
  assert.ok(skyVector({azimuth:0,elevation:0},90)[0]>.999);
});

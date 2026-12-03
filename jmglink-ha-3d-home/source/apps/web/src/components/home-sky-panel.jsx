import {a as React} from '../vendor/react.js';
import {beijingOffset, phaseName} from '../domain/home-sky.js';
import {drawBody} from '../domain/sky-icon.js';
import '../styles/home-sky.css';

function compass(body) {
  const name=['北','东北','东','东南','南','西南','西','西北'][Math.round(body.azimuth/45)%8];
  return name+' '+Math.round(body.azimuth)+'° · 高度 '+Math.round(body.elevation)+'°';
}
function drawChart(canvas, tracks, bodies, icons) {
  const g=canvas.getContext('2d'), cx=275,cy=134,r=98;
  g.clearRect(0,0,550,270);
  g.lineWidth=1;g.strokeStyle='#a6b1a3';
  for(const radius of [r,r/2]){g.beginPath();g.arc(cx,cy,radius,0,Math.PI*2);g.stroke()}
  g.font='20px system-ui';g.fillStyle='#526352';g.textAlign='center';
  for(const [name,x,y] of [['北',cx,24],['南',cx,258],['西',cx-r-21,cy+7],['东',cx+r+21,cy+7]])g.fillText(name,x,y);
  function point({azimuth,elevation}) {
    const distance=r*(1-Math.max(0,elevation)/90), heading=azimuth*Math.PI/180;
    return [cx+distance*Math.sin(heading),cy-distance*Math.cos(heading)];
  }
  tracks.forEach((track,index)=>{
    g.beginPath();g.strokeStyle=index?'#516c96':'#bc7818';g.lineWidth=2;
    track.forEach((sample,i)=>{
      const xy=point(sample);
      if(i && sample.minute===track[i-1].minute+2)g.lineTo(...xy);
      else g.moveTo(...xy);
    });
    g.stroke();
    const [x,y]=point(bodies[index]);
    g.globalAlpha=bodies[index].elevation>=0?1:.45;
    g.drawImage(icons[index],x-18,y-18,36,36);g.globalAlpha=1;
  });
}
export default function HomeSkyPanel({day,time,bodies,tracks,location,live,onLive,onPreview,sidebarDock}) {
  const chart=React.useRef(null),sun=React.useRef(null),moon=React.useRef(null);
  React.useLayoutEffect(()=>{
    drawBody(sun.current);drawBody(moon.current,bodies[1]);
    drawChart(chart.current,tracks,bodies,[sun.current,moon.current]);
  },[bodies,tracks]);
  const minute=Math.floor((time-day)/60000), local=new Date(time+beijingOffset).toISOString();
  return <details className="home-sky-panel" data-sidebar={sidebarDock}>
    <summary>日月位置 <time>{local.slice(11,16)}</time></summary>
    <div className="home-sky-body">
      <div className="sky-row"><small>{location.label} · 北京时间</small><button type="button" aria-pressed={live} onClick={onLive}>{live?'● 实时':'回到实时'}</button></div>
      <div className="sky-row"><b>{local.slice(11,16)}</b><input aria-label="预览日期" type="date" value={local.slice(0,10)} onChange={e=>{const value=e.target.valueAsNumber;if(Number.isFinite(value))onPreview(value-beijingOffset+minute*60000)}}/></div>
      <canvas ref={chart} width="550" height="270" className="sky-chart" aria-label="正北朝上的天空方位图"/>
      <div className="sky-body-values">{bodies.map((body,index)=><div key={index}><canvas ref={index?moon:sun} width="96" height="96" aria-label={index?'月相':'太阳'}/><span>{index?phaseName(body)+' · 照亮 '+Math.round(body.lit*100)+'%':'太阳'}</span><small>{compass(body)}</small></div>)}</div>
      <label>预览当天时间<input type="range" min="0" max="1439" step="1" value={minute} onChange={e=>onPreview(day+Number(e.target.value)*60000)}/></label>
      <div className="sky-row">{[['晨间',420],['正午',720],['黄昏',1020],['夜间',1260]].map(([label,m])=><button type="button" key={m} onClick={()=>onPreview(day+m*60000)}>{label}</button>)}</div>
      <small>拖动场景中的金色日弧或蓝色月弧可调时。</small>
    </div>
  </details>;
}

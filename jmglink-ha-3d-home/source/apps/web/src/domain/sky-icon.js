export function drawBody(canvas,moon){
 const g=canvas.getContext('2d');g.clearRect(0,0,96,96);g.save();g.translate(48,48);
 if(!moon){g.lineCap='round';g.lineWidth=4;g.strokeStyle='#b66b0c';for(let i=0;i<8;i++){g.rotate(Math.PI/4);g.beginPath();g.moveTo(0,29);g.lineTo(0,39);g.stroke()}
 const glow=g.createRadialGradient(-6,-8,1,0,0,24);glow.addColorStop(0,'#fff3a5');glow.addColorStop(1,'#ffb33c');g.fillStyle=glow;g.beginPath();g.arc(0,0,23,0,2*Math.PI);g.fill();g.lineWidth=2;g.stroke()}
 else{const r=34;g.fillStyle='#34465b';g.beginPath();g.arc(0,0,r,0,Math.PI*2);g.fill();g.lineWidth=2;g.strokeStyle='#8b9fb6';g.stroke();
 g.scale(moon.waxing?1:-1,1);g.beginPath();g.moveTo(0,-r);g.arc(0,0,r,-Math.PI/2,Math.PI/2);for(let i=0;i<=64;i++){const t=Math.PI/2-i*Math.PI/64;g.lineTo(r*(1-2*moon.lit)*Math.cos(t),r*Math.sin(t))}g.closePath();g.fillStyle='#fff3cf';g.fill()}
 g.restore()
}


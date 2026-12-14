import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGatewayRecording, MAX_BYTES, MAX_MS, TAIL_MS } from "../apps/web/src/domain/gateway-recording.js";
import { sendVoiceMessage } from "../apps/web/src/domain/voice-interaction.js";
import { capture } from "../apps/web/src/domain/microphone.js";
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture({ mime="audio/webm;codecs=opus", open, last="末尾", fallback=[] }={}) {
  const timers=new Map(), actions=[], clips=[], messages=[];
  let t=0, recorder;
  const track={ readyState:"live",enabled:true,stop(){this.readyState="ended";actions.push("release")} };
  const stream={getAudioTracks:()=>[track],getTracks:()=>[track]};
  class Recorder {
    static isTypeSupported(v) { return v===mime || fallback.includes(v); }
    constructor(s,opts) { assert.equal(s,stream);this.mimeType=opts.mimeType; recorder=this; }
    start() {this.state="recording";actions.push("start")}
    emit(value) {this.ondataavailable?.({data:new Blob([value],{type:this.mimeType})})}
    stop() {
      this.state="inactive";actions.push("stop");this.emit(last);this.onstop?.();
    }
  }
  const clock={setTimer:(fn,ms)=>{timers.set(fn,t+ms);return fn},clearTimer:fn=>timers.delete(fn),now:()=>t};
  function advance(ms) {
    const end=t+ms;
    for(;;) {
      const first=Array.from(timers).sort((a,b)=>a[1]-b[1])[0];
      if(!first || first[1]>end)break;
      t=first[1];timers.delete(first[0]);first[0]();
    }
    t=end;
  }
  const options={...clock,Recorder,openMicrophone:open||(()=>Promise.resolve(stream)),onAudio(){return ()=>actions.push("meter-stop")},
    onStatus:text=>messages.push(text),onSubmit:(item,meta)=>clips.push({item,meta})};
  const c=createGatewayRecording(options);
  return {c,stream,track,advance,clips,timers,actions,messages,options,get recorder(){return recorder}};
}
test("松手后 420 毫秒内保留音轨，结束后只提交一次纯 base64",async()=>{
  const f=fixture();
  assert.ok(f.c.start());assert.equal(f.c.start(),false);
  await flush();f.recorder.emit("开头");f.advance(950);f.c.release();f.c.release();
  f.advance(TAIL_MS-1);
  assert.equal(f.track.readyState,"live");assert.equal(f.clips.length,0);
  f.recorder.emit("中间");const late=f.recorder.onstop;f.advance(1);late();await flush();
  assert.deepEqual(f.actions,["start","stop","meter-stop","release"]);
  assert.equal(f.clips.length,1);assert.equal(f.c.busy,false);assert.equal(f.timers.size,0);
  const {item,meta}=f.clips[0];
  assert.deepEqual(item,{format:"webm",data:Buffer.from("开头中间末尾").toString("base64")});
  assert.equal(meta.durationMs,1370);assert.equal(await meta.blob.text(),"开头中间末尾");
});
test("允许 webm、ogg、mp4、wav 并按实际 MIME 标注",async()=>{
  for (const [mime,format] of [["audio/webm","webm"],["audio/ogg;codecs=opus","ogg"],["audio/mp4","mp4"],["audio/wav","wav"]]) {
    const f=fixture({mime});f.c.start();await flush();f.c.release();f.advance(420);await flush();
    assert.equal(f.clips[0].item.format,format);
  }
  const f=fixture({mime:"audio/unsupported"});assert.equal(f.c.start(),false);assert.equal(f.actions.length,0);
});
test("录音最多 2 MiB，空录音、超限和超过 30 秒均不发送",async()=>{
  for (const size of [0,MAX_BYTES,MAX_BYTES+1]) {
    const f=fixture({last:""});f.c.start();await flush();f.recorder.emit(new Uint8Array(size));
    f.c.release();f.advance(420);
    for (let i=0;f.c.busy && i<100;i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(f.clips.length,size===MAX_BYTES?1:0);assert.equal(f.track.readyState,"ended");
  }
  const f=fixture();f.c.start();await flush();f.advance(MAX_MS);f.c.release();await flush();
  assert.equal(f.c.busy,false);assert.equal(f.track.readyState,"ended");assert.equal(f.clips.length,0);
  assert.match(f.messages.at(-1),/30/);
});
test("接近上限时缩短收尾，避免超时截成部分指令",async()=>{
  const f=fixture();f.c.start();await flush();f.advance(29900);f.c.release();f.advance(100);await flush();
  assert.ok(f.clips[0].meta.durationMs<30000);
});
test("等待授权时松手，迟到的音轨必须释放",async()=>{
  let grant;
  const f=fixture({open:()=>new Promise(resolve=>grant=resolve)});f.c.start();f.c.release();grant(f.stream);
  await flush();assert.equal(f.c.busy,false);assert.deepEqual(f.actions,["release"]);assert.equal(f.clips.length,0);
});
test("录音错误、断麦、取消、自然中断都不上传且计时器归零",async()=>{
  for (const why of ["error","cancel","missing","ended","early","during-convert"]) {
    const f=fixture();f.c.start();await flush();f.recorder.emit("临时");
    const late=f.recorder.onstop;
    if (why==="error") f.recorder.onerror();
    else if(why==="missing")f.track.onended();
    else if(why==="ended")f.recorder.onstop();
    else if(why==="early")f.c.cancel();
    else {f.c.release();f.advance(why==="cancel"?200:420);f.c.cancel()}
    late();f.advance(50000);await flush();
    assert.equal(f.clips.length,0,why);assert.equal(f.track.readyState,"ended",why);
    assert.equal(f.c.busy,false);assert.equal(f.timers.size,0);
  }
});
test("语音 start 仅发一次，断开后按原请求标识轮询，回显转写文字",async()=>{
  const calls=[],transcripts=[];
  const id={clientSessionId:"fixture",requestId:"req-1"};
  const audio={data:"YQ==",format:"webm"};
  const reply=await sendVoiceMessage({...id,audio},()=>{},async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body)});
    if(url.endsWith("/start"))throw new TypeError("disconnected");
    return Response.json({state:"completed",result:{transcript:" 把音量调到百分之五 ",text:"已处理"}});
  },0,{onTranscript:t=>transcripts.push(t)});
  assert.equal(reply,"已处理");assert.deepEqual(transcripts,["把音量调到百分之五"]);
  assert.equal(calls.length,2);assert.deepEqual(calls[0].body,{...id,audio});assert.deepEqual(calls[1].body,id);
});
test("明确拒绝的音频不重发、不查询不存在的任务",async()=>{
  for(const status of [400,413,415,422]){
    let count=0;
    await assert.rejects(sendVoiceMessage({audio:{data:"a",format:"webm"}},null,async()=>{
      count++;return Response.json({error:"音频被拒绝"},{status});
    },1),/音频被拒绝/);
    assert.equal(count,1);
  }
});
test("原组件 Hermes 不访问浏览器语音识别，保留麦克风和文字请求",async()=>{
  const app=readFileSync(new URL("../apps/web/src/app/app.js",import.meta.url),"utf8");
  const fragment=app.slice(app.indexOf("function et() {"),app.indexOf("const tt ="));
  const Ue=app.slice(app.indexOf("let voiceClientSessionId;"),app.indexOf("async function jt("));
  const f=fixture(), states=[],refs=[],inputs=[],requests=[],timers=new Map();
  let i=0,j=0;
  const hooks={useState(value){const index=i++;if(!(index in states))states[index]=value;
    return [states[index],v=>{states[index]=typeof v==="function"?v(states[index]):v}]},
    useRef(value){const index=j++;return refs[index]??={current:value}},useEffect(){}};
  const runtime={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
  const window={navigator:{mediaDevices:{
    enumerateDevices:async()=>[{kind:"audioinput",deviceId:"default"}],
    getUserMedia:async({audio})=>{inputs.push(audio);return f.stream}
  }},setTimeout(fn,delay){timers.set(fn,delay);return fn},clearTimeout(fn){timers.delete(fn)},
    get SpeechRecognition(){assert.fail("Hermes must not invoke SpeechRecognition")}};
  const run=new Function("n","r","window","createGatewayRecording","capture","watchLevel","sendVoiceMessage",
    "Re","Ae","Ce","VoiceAssistantSettings","VoiceClarification","playVoiceReply","stopVoiceReply",
    Ue+fragment+";return et;")(
    hooks,runtime,window, opts=>createGatewayRecording({...f.options,...opts}),capture,()=>()=>{},
    async(input,_a,_b,_c,{onTranscript})=>{
      requests.push(input);onTranscript?.("把音量调整到百分之五");return "收到";
    },null,null,null,()=>null,()=>null,()=>{},()=>{});
  function draw(){i=0;j=0;return run()}
  function find(node,pred){
    if(!node||typeof node!=="object")return;
    if(pred(node.props||{}))return node.props;
    for(const child of [node.props?.children].flat(Infinity)){const found=find(child,pred);if(found)return found}
  }
  const settings=find(draw(),p=>p.onConfigChange);
  const target={setPointerCapture(){},hasPointerCapture(){return true},releasePointerCapture(){}};
  const event={button:0,currentTarget:target,pointerId:1};
  const press=async()=>{
    const button=find(draw(),p=>p.className?.startsWith("voice-fab"));
    button.onPointerDown(event);
    const start=[...timers].find(([,delay])=>delay===320)[0];start();
    await flush();button.onPointerUp(event);f.advance(TAIL_MS);await flush();
  };
  await press();assert.equal(inputs.length,0,"未加载配置不录音");
  settings.onConfigChange({provider:"hermes"});
  await press();
  assert.deepEqual(inputs,[{deviceId:{exact:"default"}}]);
  assert.equal(requests.length,1);assert.equal("text" in requests[0],false);
  assert.equal(requests[0].audio.format,"webm");
  assert.ok(find(draw(),p=>p.children==="把音量调整到百分之五"));
  const button=find(draw(),p=>p.className?.startsWith("voice-fab"));
  button.onClick();button.onClick();
  find(draw(),p=>p.placeholder==="键入指令…").onChange({target:{value:"查看播放状态"}});
  find(draw(),p=>p.className==="voice-input").onSubmit({preventDefault(){}});
  await flush();assert.equal(requests[1].text,"查看播放状态");
  assert.equal("audio" in requests[1],false);
  assert.equal(requests[1].clientSessionId,requests[0].clientSessionId);
  assert.notEqual(requests[1].requestId,requests[0].requestId);
});

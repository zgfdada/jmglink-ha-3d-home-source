import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createPortableSettings,backupKeyAuthorization,normalizeBackupSettings} from "../apps/server/src/config/instanceSettings.js";
import {VoiceAssistant} from "../apps/server/src/voice-assistant/VoiceAssistant.js";
import {HaConfigStore} from "../apps/server/src/config/haConfigStore.js";

test("real HA and Hermes settings are portable only when requested and redacted restore cannot redirect an existing key", async () => {
  const dir=await mkdtemp(path.join(tmpdir(),"ha3d-config-v2-"));
  try {
    const ha={configure:async obj=>{ha.target=obj;}}, voice=await VoiceAssistant.create(dir,ha);
    const haConfigStore=await HaConfigStore.create(dir);
    await haConfigStore.save({url:"http://ha.example.test:8123",token:"fixture-ha-token"});
    await voice.save({provider:"hermes",hermes:{baseUrl:"https://hermes.example.test",apiKey:"fixture-hermes-secret"},playback:{enabled:true,volume:0.72}});
    const file=path.join(dir,"home-display-mode.json");
    await writeFile(file,JSON.stringify({defaultDisplayMode:"2d",planTheme:"green",version:7}));
    const store=createPortableSettings({dataDir:dir,mode:"standalone",haConfigStore,ha,voice});
    const redacted=await store.snapshot("redacted"), full=await store.snapshot("full");
    assert.doesNotMatch(JSON.stringify(redacted),/fixture-|example\.test/);
    assert.match(JSON.stringify(full),/fixture-ha-token/);
    assert.match(JSON.stringify(full),/fixture-hermes-secret/);
    assert.equal(redacted.display.defaultDisplayMode,"2d");
    await voice.save({hermes:{baseUrl:"https://target.example.test",apiKey:"destination-key"}});
    redacted.voice.hermes.baseUrl="https://attacker.example.test";
    redacted.haConnection=full.haConnection;
    await store.apply(redacted,"redacted");
    assert.equal(voice.config.hermes.baseUrl,"https://target.example.test");
    assert.equal(voice.config.hermes.apiKey,"destination-key");
    assert.equal(ha.target,undefined);
    await store.apply(full,"full");
    assert.equal(voice.config.hermes.apiKey,"fixture-hermes-secret");
    assert.equal(ha.target.token,"fixture-ha-token");
    assert.throws(()=>normalizeBackupSettings({...full,haConnection:{...full.haConnection,websocketUrl:"ws://different.test/api/websocket"}},"full"));
    const keyfile=path.join(dir,"backup-admin.key"), auth=backupKeyAuthorization(keyfile);
    assert.equal(await auth("missing"),false);
    await writeFile(keyfile,"fake-administrator-backup-key-for-test");
    assert.equal(await auth("wrong"),false);
    assert.equal(await auth("fake-administrator-backup-key-for-test"),true);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

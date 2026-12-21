import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { recordDevices, deviceHistory } from '../src/lib/server/devices.js';
import { diskForecast,hostReport } from '../src/lib/server/host.js';

test('Independent GPU and drive samples survive device reordering, host change and retention',()=>{
 const db=new DatabaseSync(':memory:');
 const now=1800000000000;
 const a={machineKey:'lab',gpus:[{id:'one',busy:11},{id:'two',busy:78,encode:34}],drives:[{id:'ssd',readBps:32},{id:'hdd',writeBps:123}],disks:[]};
 recordDevices(db,a,now);
 recordDevices(db,{...a,gpus:[...a.gpus].reverse()},now+300000);
 const h=deviceHistory(db,a,'24h',now+300000);
 assert.deepEqual(h['gpu:one'].map(p=>p[1]),[11,11]);
 assert.equal(h['gpu:two'][1][4],34);
 assert.equal(h['drive:ssd'][1][1],32);
 assert.equal(h['drive:hdd'][1][1],null);
 assert.equal(h['drive:hdd'][1][2],123);
 assert.deepEqual(deviceHistory(db,{machineKey:'main'},'24h',now),{});
 for(const r of ['7d','30d','90d','365d'])assert.equal(deviceHistory(db,a,r,now+300000)['gpu:two'][0][1],78);
 recordDevices(db,{machineKey:'main'},now+401*864e5);
 assert.equal(db.prepare('select count(*) n from device_metrics').get().n,0);
 db.close();
});
test('Forecast includes less full mount and does not infer a rate without enough samples',()=>{
 const db=new DatabaseSync(':memory:');
 const now=1800000000000;
 const s={hostname:'a',disks:[{mount:'/',used:90,avail:10},{mount:'/films',used:0,avail:1e11}]};
 for(let i=0;i<42;i++){
  s.disks[1].used=i*1e7;
  recordDevices(db,s,now+i*300000);
 }
 const rows=deviceHistory(db,s,'24h',now+42*300000)['mount:/films'].map(([t,,diskUsed])=>({t,diskUsed,diskMount:'/films'}));
 assert.equal(diskForecast(rows.slice(0,20),s.disks[1]),null);
 assert.ok(diskForecast(rows,s.disks[1]).days>0);
 db.close();
});

test('Only explicit SMART failure produces drive alarm',()=>{
 for (const smart of [false,null,true]) {
  const report=hostReport({drives:[{name:'sda',smart}],mem:{total:100,available:50}}, {ok:true,error:null});
  assert.equal(report.items.some(i=>i.title.includes('SMART')),smart===false);
 }
});

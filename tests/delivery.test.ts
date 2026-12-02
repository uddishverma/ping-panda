import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.SQLITE_PATH=join(mkdtempSync(join(tmpdir(),'delivery-test-')),'test.db');
process.env.DELIVERY_MODE='discord';
process.env.ENCRYPTION_KEY='a'.repeat(64);
delete process.env.DATABASE_URL;
const {save,get}=await import('../src/lib/db');
const {encrypt}=await import('../src/lib/secrets');
const {deliver,drain}=await import('../src/lib/delivery');
test('delivery retries honor backoff, claim once, and finish after Discord accepts',async()=>{
 const tenant='delivery-test',channelId='channel',id='event';
 await save({id:channelId,tenant,kind:'channel',payload:JSON.stringify({webhook:encrypt('https://discord.com/api/webhooks/123/test')})});
 await save({id,tenant,kind:'event',payload:JSON.stringify({id,channelId,status:'pending',attempts:0,nextAttempt:0,createdAt:new Date().toISOString(),event:{id:'00000000-0000-4000-8000-000000000000',title:'Test',description:'',category:'test'}})});
 const original=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async()=>{calls++;return new Response(null,{status:429,headers:{'retry-after':'30'}})};
  await Promise.all([deliver(tenant,id),deliver(tenant,id)]);
  let item=JSON.parse((await get(id))!.payload);assert.equal(calls,1);assert.equal(item.status,'failed');assert.ok(item.nextAttempt>Date.now()+28000);
  await deliver(tenant,id);assert.equal(calls,1);
  item.nextAttempt=0;await save({id,tenant,kind:'event',payload:JSON.stringify(item)});
  globalThis.fetch=async()=>{calls++;throw new Error('Network offline')};await deliver(tenant,id);
  item=JSON.parse((await get(id))!.payload);assert.equal(item.attempts,2);assert.ok(item.nextAttempt>Date.now());
  item.nextAttempt=0;await save({id,tenant,kind:'event',payload:JSON.stringify(item)});
  globalThis.fetch=async()=>{calls++;return new Response(null,{status:204})};assert.equal(await drain(tenant),1);
  item=JSON.parse((await get(id))!.payload);assert.equal(item.status,'delivered');assert.equal(item.attempts,3);
  await deliver(tenant,id);assert.equal(calls,3);
 }finally{globalThis.fetch=original;}
});

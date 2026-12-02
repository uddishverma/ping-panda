import {test} from 'node:test';
import assert from 'node:assert/strict';
test('PostgreSQL migration supports tenant queries, unique IDs and CAS quotas',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
 const {insert,get,list,reserve,release,remove}=await import('../src/lib/db');
 const tenant='pg-test-'+crypto.randomUUID(),id=tenant+':record',quota=tenant+':quota';
 try{assert.ok(await insert({id,tenant,kind:'test',payload:'{}'}));assert.equal(await insert({id,tenant,kind:'test',payload:'{}'}),false);assert.equal((await list(tenant,'test')).length,1);assert.equal((await list(tenant+'-other','test')).length,0);
 const reservations=await Promise.all(Array.from({length:10},()=>reserve(quota,tenant,3)));assert.equal(reservations.filter(Boolean).length,3);await release(quota);assert.equal((await get(quota))?.payload,'2');
 }finally{await remove(id);await remove(quota);}
});

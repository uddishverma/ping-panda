import {createHmac,randomUUID} from 'node:crypto';
const {PANDA_ENDPOINT,PANDA_SECRET}=process.env;
if(!PANDA_ENDPOINT||!PANDA_SECRET)throw new Error('Set PANDA_ENDPOINT and PANDA_SECRET in your environment');
const body=JSON.stringify({id:randomUUID(),title:'New signup',category:'signup',description:'Sent from the example Node client'});
const timestamp=String(Math.floor(Date.now()/1000));
const signature=createHmac('sha256',PANDA_SECRET).update(timestamp+'.'+body).digest('hex');
const response=await fetch(PANDA_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','x-panda-timestamp':timestamp,'x-panda-signature':signature},body});
console.log(response.status,await response.json());if(!response.ok)process.exitCode=1;

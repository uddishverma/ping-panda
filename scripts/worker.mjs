const {APP_URL,WORKER_TOKEN}=process.env;if(!APP_URL||!WORKER_TOKEN)throw new Error('Set APP_URL and WORKER_TOKEN');
const response=await fetch(new URL('/api/worker',APP_URL),{method:'POST',headers:{authorization:'Bearer '+WORKER_TOKEN},signal:AbortSignal.timeout(240000)});console.log(response.status,await response.json());if(!response.ok)process.exitCode=1;

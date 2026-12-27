import 'dotenv/config';
import {migrate} from './db';
import {processNextJob} from './jobs';
await migrate();
console.log('Mirro AI worker listening for queued jobs');
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
while(true){
 try{if(!await processNextJob())await sleep(1000);}
 catch(e){console.error('Worker error',e);await sleep(3000);}
}

import {pool,tx} from './db';
import {generate} from './ai';
// Injectable provider allows integration tests to exercise the actual queue
// without billing a user's Gemini account.
export async function processNextJob(provider:typeof generate=generate):Promise<boolean>{
 await pool.query("UPDATE ai_jobs SET status='failed',error='Worker timed out; submit again',updated_at=now() WHERE status='processing' AND updated_at<now()-interval '3 minutes'");
 const job=await tx(async c=>{const row=(await c.query("SELECT * FROM ai_jobs WHERE status='queued' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1")).rows[0];if(row)await c.query("UPDATE ai_jobs SET status='processing',updated_at=now() WHERE id=$1",[row.id]);return row;});
 if(!job)return false;
 try{const result=await provider(job.kind,job.input,job.id);await pool.query("UPDATE ai_jobs SET status='completed',result=$1,updated_at=now() WHERE id=$2 AND status='processing'",[JSON.stringify(result),job.id]);}
 catch(e){await pool.query("UPDATE ai_jobs SET status='failed',error=$1,updated_at=now() WHERE id=$2 AND status='processing'",[e instanceof Error?e.message:'AI processing failed',job.id]);}
 return true;
}

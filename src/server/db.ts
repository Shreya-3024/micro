import 'dotenv/config';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
export const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
export async function migrate(){await tx(async c=>{await c.query('SELECT pg_advisory_xact_lock(493017)');await c.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));});}
export async function tx<T>(fn:(c:pg.PoolClient)=>Promise<T>){const c=await pool.connect();try{await c.query('BEGIN');const v=await fn(c);await c.query('COMMIT');return v;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}

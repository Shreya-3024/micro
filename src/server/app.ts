import express,{type Response,type NextFunction} from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {z,ZodError} from 'zod';
import * as Y from 'yjs';
import {pool,tx} from './db';
import {auth,permit,sign,type Req} from './auth';
import {roomFor,flush} from './crdt';
import {list,objects,objectSchema,put,restore} from '../shared/board';
const wrap=(fn:(req:Req,res:Response)=>Promise<unknown>)=>(req:Req,res:Response,next:NextFunction)=>{fn(req,res).catch(next);};
const uuid=z.string().uuid();
const label=z.string().trim().min(1).max(120);
const edit=permit('owner','editor');
const owner=permit('owner');
const member=permit();
const nameBody=z.object({name:label});
const error=(status:number,message:string)=>Object.assign(new Error(message),{status});
export function createApp(){
 const app=express();app.disable('x-powered-by');app.set('trust proxy',1);app.use(express.json({limit:'2mb'}));
 app.get('/api/health',wrap(async(_req,res)=>{await pool.query('SELECT 1');res.json({ok:true});}));
 const authLimit=rateLimit({windowMs:60_000,limit:30,standardHeaders:true,legacyHeaders:false});
 app.post('/api/auth/register',authLimit,wrap(async(req,res)=>{
  const {name,email,password}=z.object({name:label,email:z.string().email().transform(s=>s.toLowerCase()),password:z.string().min(8).max(128)}).parse(req.body);
  const user={id:randomUUID(),name,email};try{await tx(async c=>{await c.query('INSERT INTO users VALUES($1,$2,$3,$4)',[user.id,name,email,await bcrypt.hash(password,10)]);
   const w=randomUUID();await c.query('INSERT INTO workspaces VALUES($1,$2,$3)',[w,name+"'s workspace",user.id]);await c.query('INSERT INTO workspace_members VALUES($1,$2)',[w,user.id]);});}catch(e:any){if(e.code==='23505')throw error(409,'Email already registered');throw e;}
  res.status(201).json({user,token:sign(user)});
 }));
 app.post('/api/auth/login',authLimit,wrap(async(req,res)=>{
  const {email,password}=z.object({email:z.string().email(),password:z.string().max(128)}).parse(req.body);
  const u=(await pool.query('SELECT * FROM users WHERE email=$1',[email.toLowerCase()])).rows[0];
  if(!u||!await bcrypt.compare(password,u.password))throw error(401,'Invalid email or password');
  const user={id:u.id,name:u.name,email:u.email};res.json({user,token:sign(user)});
 }));
 app.post('/api/eval/session',rateLimit({windowMs:60_000,limit:60}),wrap(async(_req,res)=>{
  if(process.env.ENABLE_EVAL_ENDPOINTS!=='true')throw error(404,'Not found');
  const board_id=randomUUID(),workspace=randomUUID();const tokens:Record<string,string>={};
  await tx(async c=>{for(const role of ['owner','editor','commenter','viewer']){
   const user={id:randomUUID(),name:'Eval '+role,email:randomUUID()+'@eval.invalid'};
   await c.query('INSERT INTO users VALUES($1,$2,$3,$4)',[user.id,user.name,user.email,'!disabled']);
   if(role==='owner'){await c.query('INSERT INTO workspaces VALUES($1,$2,$3)',[workspace,'Evaluation workspace',user.id]);await c.query('INSERT INTO boards(id,workspace_id,name) VALUES($1,$2,$3)',[board_id,workspace,'Evaluation board']);}
   await c.query('INSERT INTO workspace_members VALUES($1,$2)',[workspace,user.id]);await c.query('INSERT INTO board_members VALUES($1,$2,$3)',[board_id,user.id,role]);tokens[role+'_token']=sign(user);
  }});res.status(201).json({board_id,...tokens});
 }));
 app.use('/api',auth);
 app.get('/api/me',(req:Req,res)=>res.json({user:req.user}));
 app.get('/api/workspaces',wrap(async(req,res)=>res.json({workspaces:(await pool.query('SELECT w.* FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=$1 ORDER BY w.name',[req.user!.id])).rows})));
 app.post('/api/workspaces',wrap(async(req,res)=>{
  const {name}=nameBody.parse(req.body);const id=randomUUID();await tx(async c=>{await c.query('INSERT INTO workspaces VALUES($1,$2,$3)',[id,name,req.user!.id]);await c.query('INSERT INTO workspace_members VALUES($1,$2)',[id,req.user!.id]);});res.status(201).json({id,name});
 }));
 app.get('/api/boards',wrap(async(req,res)=>res.json({boards:(await pool.query('SELECT b.*,m.role,w.name workspace_name FROM boards b JOIN board_members m ON m.board_id=b.id JOIN workspaces w ON w.id=b.workspace_id WHERE m.user_id=$1 ORDER BY b.created_at DESC',[req.user!.id])).rows})));
 app.post('/api/boards',wrap(async(req,res)=>{
  const {name,workspace_id}=nameBody.extend({workspace_id:uuid}).parse(req.body);const id=randomUUID();
  await tx(async c=>{if(!(await c.query('SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',[workspace_id,req.user!.id])).rowCount)throw error(403,'Workspace access required');
   await c.query('INSERT INTO boards(id,workspace_id,name) VALUES($1,$2,$3)',[id,workspace_id,name]);await c.query('INSERT INTO board_members VALUES($1,$2,$3)',[id,req.user!.id,'owner']);});res.status(201).json({id});
 }));
 const base='/api/boards/:board_id';
 app.get(base,member,wrap(async(req,res)=>{const board=(await pool.query('SELECT * FROM boards WHERE id=$1',[req.params.board_id])).rows[0];res.json({board:{...board,role:req.role}});}));
 app.patch(base,owner,wrap(async(req,res)=>{const {name}=nameBody.parse(req.body);await pool.query('UPDATE boards SET name=$1 WHERE id=$2',[name,req.params.board_id]);res.json({name});}));
 app.get(base+'/members',member,wrap(async(req,res)=>res.json({members:(await pool.query('SELECT u.id,u.name,u.email,m.role FROM users u JOIN board_members m ON m.user_id=u.id WHERE m.board_id=$1',[req.params.board_id])).rows})));
 app.patch(base+'/members/:id',owner,wrap(async(req,res)=>{const {role}=z.object({role:z.enum(['editor','commenter','viewer'])}).parse(req.body);await pool.query("UPDATE board_members SET role=$1 WHERE board_id=$2 AND user_id=$3 AND role<>'owner'",[role,req.params.board_id,uuid.parse(req.params.id)]);res.json({ok:true});}));
 app.post(base+'/share',owner,wrap(async(req,res)=>{const {role}=z.object({role:z.enum(['editor','commenter','viewer'])}).parse(req.body);const code=randomUUID();await pool.query('INSERT INTO share_links(code,board_id,role) VALUES($1,$2,$3)',[code,req.params.board_id,role]);res.json({code,path:'/join/'+code});}));
 app.post('/api/share/:code/join',wrap(async(req,res)=>{
  const s=(await pool.query('SELECT s.*,b.workspace_id FROM share_links s JOIN boards b ON b.id=s.board_id WHERE code=$1 AND expires_at>now()',[uuid.parse(req.params.code)])).rows[0];if(!s)throw error(404,'Invalid or expired share link');
  await tx(async c=>{await c.query('INSERT INTO workspace_members VALUES($1,$2) ON CONFLICT DO NOTHING',[s.workspace_id,req.user!.id]);await c.query('INSERT INTO board_members VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[s.board_id,req.user!.id,s.role]);});res.json({board_id:s.board_id});
 }));
 app.get(base+'/objects',member,wrap(async(req,res)=>{const r=await roomFor(req.params.board_id);res.json({objects:list(r.doc)});}));
 app.post(base+'/objects',edit,wrap(async(req,res)=>{const fields=objectSchema.parse(req.body);const r=await roomFor(req.params.board_id);const id=randomUUID();r.doc.transact(()=>put(r.doc,id,fields),'rest');await flush(r);res.status(201).json({id});}));
 app.patch(base+'/objects/:id',edit,wrap(async(req,res)=>{const fields=objectSchema.partial().parse(req.body);const r=await roomFor(req.params.board_id);if(!objects(r.doc).has(req.params.id))throw error(404,'Object not found');r.doc.transact(()=>put(r.doc,req.params.id,fields),'rest');await flush(r);res.json({id:req.params.id,...objects(r.doc).get(req.params.id)!.toJSON()});}));
 app.delete(base+'/objects/:id',edit,wrap(async(req,res)=>{const r=await roomFor(req.params.board_id);r.doc.transact(()=>objects(r.doc).delete(req.params.id),'rest');await flush(r);res.json({ok:true});}));
 app.get(base+'/versions',member,wrap(async(req,res)=>res.json({versions:(await pool.query('SELECT id,label,created_at FROM board_versions WHERE board_id=$1 ORDER BY created_at DESC',[req.params.board_id])).rows})));
 app.post(base+'/versions',edit,wrap(async(req,res)=>{const {name}=nameBody.parse(req.body);const r=await roomFor(req.params.board_id);await flush(r);const id=randomUUID();await pool.query('INSERT INTO board_versions(id,board_id,label,data) VALUES($1,$2,$3,$4)',[id,req.params.board_id,name,Buffer.from(Y.encodeStateAsUpdate(r.doc))]);res.status(201).json({id});}));
 app.post(base+'/versions/:id/restore',owner,wrap(async(req,res)=>{const v=(await pool.query('SELECT data FROM board_versions WHERE id=$1 AND board_id=$2',[uuid.parse(req.params.id),req.params.board_id])).rows[0];if(!v)throw error(404,'Version not found');const old=new Y.Doc();Y.applyUpdate(old,v.data);const r=await roomFor(req.params.board_id);restore(r.doc,list(old));old.destroy();await flush(r);res.json({ok:true});}));
 app.get(base+'/comments',member,wrap(async(req,res)=>res.json({comments:(await pool.query('SELECT c.*,u.name FROM comments c JOIN users u ON u.id=c.user_id WHERE board_id=$1 ORDER BY created_at',[req.params.board_id])).rows})));
 app.post(base+'/comments',permit('owner','editor','commenter'),wrap(async(req,res)=>{
  const {object_id,body,parent_id,mentions}=z.object({object_id:z.string().min(1),body:z.string().trim().min(1).max(4000),parent_id:uuid.optional(),mentions:z.array(uuid).max(30).default([])}).parse(req.body);
  const board=req.params.board_id;const r=await roomFor(board);if(!objects(r.doc).has(object_id))throw error(404,'Object not found');
  const id=randomUUID();await tx(async c=>{if(parent_id&&!(await c.query('SELECT 1 FROM comments WHERE id=$1 AND board_id=$2 AND object_id=$3',[parent_id,board,object_id])).rowCount)throw error(400,'Invalid parent');
   await c.query('INSERT INTO comments(id,board_id,object_id,user_id,parent_id,body) VALUES($1,$2,$3,$4,$5,$6)',[id,board,object_id,req.user!.id,parent_id??null,body]);
   for(const uid of new Set(mentions)){if(uid!==req.user!.id&&(await c.query('SELECT 1 FROM board_members WHERE board_id=$1 AND user_id=$2',[board,uid])).rowCount)await c.query('INSERT INTO notifications(id,user_id,board_id,object_id,body) VALUES($1,$2,$3,$4,$5)',[randomUUID(),uid,board,object_id,req.user!.name+' mentioned you: '+body.slice(0,200)]);}
  });res.status(201).json({id});
 }));
 app.get('/api/notifications',wrap(async(req,res)=>res.json({notifications:(await pool.query('SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100',[req.user!.id])).rows})));
 app.post('/api/notifications/:id/read',wrap(async(req,res)=>{await pool.query('UPDATE notifications SET read=true WHERE id=$1 AND user_id=$2',[uuid.parse(req.params.id),req.user!.id]);res.json({ok:true});}));
 app.post(base+'/ai/jobs',edit,rateLimit({windowMs:60_000,limit:20}),wrap(async(req,res)=>{
  const {kind,prompt,selected}=z.object({kind:z.enum(['cluster_sticky_notes','text_to_diagram','summarize_board']),prompt:z.string().max(2000).default(''),selected:z.array(z.string()).max(200).default([])}).parse(req.body);
  if(kind==='text_to_diagram'&&!prompt.trim())throw error(400,'Enter a diagram prompt');
  const r=await roomFor(req.params.board_id);const all=list(r.doc);const input=kind==='cluster_sticky_notes'?all.filter(o=>o.type==='sticky'&&selected.includes(o.id)):all.slice(0,300);
  if(kind==='cluster_sticky_notes'&&input.length<2)throw error(400,'Select at least two sticky notes');
  const id=randomUUID();await pool.query('INSERT INTO ai_jobs(id,board_id,user_id,kind,input) VALUES($1,$2,$3,$4,$5)',[id,req.params.board_id,req.user!.id,kind,JSON.stringify({prompt,objects:input.map(o=>({...o,text:o.text.slice(0,1000)})),bounds:all.reduce((x,o)=>Math.max(x,o.x+o.w),0)})]);res.status(202).json({id,status:'queued'});
 }));
 app.get(base+'/ai/jobs',edit,wrap(async(req,res)=>res.json({jobs:(await pool.query('SELECT id,kind,status,result,error,created_at FROM ai_jobs WHERE board_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 20',[req.params.board_id,req.user!.id])).rows})));
 app.get(base+'/ai/jobs/:id',edit,wrap(async(req,res)=>{const j=(await pool.query('SELECT id,kind,status,result,error FROM ai_jobs WHERE id=$1 AND board_id=$2 AND user_id=$3',[uuid.parse(req.params.id),req.params.board_id,req.user!.id])).rows[0];if(!j)throw error(404,'Job not found');res.json(j);}));
 app.use('/api',(_req,res)=>res.status(404).json({error:'Not found'}));
 const dist=resolve('dist');if(existsSync(dist)){app.use(express.static(dist));app.get('*',(_req,res)=>res.sendFile(resolve(dist,'index.html')));}
 app.use((e:any,_req:Req,res:Response,_next:NextFunction)=>{if(e instanceof ZodError){res.status(400).json({error:e.issues.map(i=>i.path.join('.')+': '+i.message).join('; ')});return;}if(e.status){res.status(e.status).json({error:e.message});return;}console.error(e);res.status(500).json({error:'Internal server error'});});
 return app;
}

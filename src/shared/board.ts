import * as Y from 'yjs';
import {z} from 'zod';
export const types=['sticky','rect','ellipse','text','connector','frame'] as const;
export const objectSchema=z.object({type:z.enum(types),x:z.number().finite(),y:z.number().finite(),w:z.number().positive().max(100000),h:z.number().positive().max(100000),text:z.string().max(10000),fill:z.string().max(80).optional(),from:z.string().optional(),to:z.string().optional()});
export type BoardObject=z.infer<typeof objectSchema>&{id:string};
export type Role='owner'|'editor'|'commenter'|'viewer';
export const canEdit=(r:Role)=>r==='owner'||r==='editor';
export const canComment=(r:Role)=>r!=='viewer';
export const objects=(doc:Y.Doc)=>doc.getMap<Y.Map<unknown>>('objects');
export const list=(doc:Y.Doc):BoardObject[]=>Array.from(objects(doc),([id,m])=>({...m.toJSON(),id}) as BoardObject);
export function put(doc:Y.Doc,id:string,fields:Partial<Omit<BoardObject,'id'>>) {
 let m=objects(doc).get(id);
 if(!m){m=new Y.Map();objects(doc).set(id,m);}
 for(const [k,v] of Object.entries(fields)) if(v!==undefined)m.set(k,v);
}
export function restore(doc:Y.Doc,target:BoardObject[]) {
 doc.transact(()=>{const ids=new Set(target.map(o=>o.id)); for(const id of objects(doc).keys())if(!ids.has(id))objects(doc).delete(id);
 for(const {id,...fields} of target){const m=objects(doc).get(id);if(m)for(const k of m.keys())if(!(k in fields))m.delete(k);put(doc,id,fields);}},'restore');
}
export type Operation={id:string; fields:Partial<Omit<BoardObject,'id'>>; before?:Partial<Omit<BoardObject,'id'>>};
export function applyOps(doc:Y.Doc,ops:Operation[],origin:unknown,jobId:string) {
 const applied=doc.getMap('appliedJobs'); if(applied.has(jobId))return false;
 doc.transact(()=>{for(const op of ops){if(op.before){const m=objects(doc).get(op.id);if(!m||Object.entries(op.before).some(([k,v])=>m.get(k)!==v))continue;}put(doc,op.id,op.fields);}
 applied.set(jobId,true);},origin);return true;
}

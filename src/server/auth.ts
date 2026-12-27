import 'dotenv/config';
import jwt from 'jsonwebtoken';
import type {Request,Response,NextFunction} from 'express';
import {pool} from './db';
import type {Role} from '../shared/board';
export type User={id:string;name:string;email:string};
export type Req=Request&{user?:User;role?:Role};
const secret=()=>{const s=process.env.JWT_SECRET;if(!s||s.length<32)throw new Error('JWT_SECRET must have at least 32 characters');return s;};
export const sign=(user:User)=>jwt.sign({id:user.id,name:user.name,email:user.email},secret(),{expiresIn:'7d'});
export function verify(token:string):User{const u=jwt.verify(token,secret()) as User;if(!u.id)throw new Error('Invalid token');return u;}
export function auth(req:Req,res:Response,next:NextFunction){try{const h=req.headers.authorization;if(!h?.startsWith('Bearer '))throw new Error();req.user=verify(h.slice(7));next();}catch{res.status(401).json({error:'Authentication required'});}}
export async function roleFor(board:string,user:string):Promise<Role|undefined>{if(!/^[0-9a-f-]{36}$/i.test(board))return;return (await pool.query('SELECT role FROM board_members WHERE board_id=$1 AND user_id=$2',[board,user])).rows[0]?.role;}
export function permit(...roles:Role[]){return async(req:Req,res:Response,next:NextFunction)=>{try{const r=await roleFor(req.params.board_id,req.user!.id);if(!r||roles.length&&!roles.includes(r)){res.status(403).json({error:'Insufficient board permissions'});return;}req.role=r;next();}catch(e){next(e);}};}

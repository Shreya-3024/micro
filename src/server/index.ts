import 'dotenv/config';
import {createServer} from 'node:http';
import {migrate} from './db';
import {createApp} from './app';
import {attachSync} from './crdt';
if(!process.env.DATABASE_URL||!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32)throw new Error('Set DATABASE_URL and a JWT_SECRET of 32+ characters in .env');
await migrate();
const server=createServer(createApp());attachSync(server);
server.listen(Number(process.env.PORT||3001),'0.0.0.0',()=>console.log('Mirro API and WebSocket ready'));

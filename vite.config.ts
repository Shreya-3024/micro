import {defineConfig} from 'vite';
export default defineConfig({server:{proxy:{'/api':'http://localhost:3001','/sync':{target:'ws://localhost:3001',ws:true}}},build:{outDir:'dist'}});

import { mkdirSync } from 'node:fs';
import { openDatabase } from './local-db';
import { handle } from './server';
import { setTimeZone, taskName } from './schedule';
import type { Env } from './types';
import { saved } from './secrets';
const dataDir=process.env.DATA_DIR??'.data';
mkdirSync(dataDir,{recursive:true});export const {db}=openDatabase(`${dataDir}/brave.sqlite`);
setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
const icons=new Set(['favicon.ico','favicon-32.png','icon.svg','icon-192.png','icon-512.png','icon-maskable-512.png','manifest.webmanifest']);
const build=await Bun.build({entrypoints:['src/client.ts'],target:'browser',minify:false});if(!build.success)throw new Error(String(build.logs));const clientCode=await build.outputs[0].text();
const env:Env={MARKET:'US',OWNER:'local',SCHEDULED:Bun.spawnSync(['schtasks','/query','/tn',taskName],{stdout:'ignore',stderr:'ignore'}).exitCode===0,DB:db,RESEND_API_KEY:process.env.RESEND_API_KEY,EMAIL_FROM:process.env.EMAIL_FROM,APP_URL:process.env.APP_URL,CRON_SECRET:process.env.CRON_SECRET,DAILY_EMAIL_LIMIT:process.env.DAILY_EMAIL_LIMIT};
// A throwaway data folder means a test run, which must never send real email.
let lookedAt=0;
async function connectAccounts(){
 if(process.env.DATA_DIR||Date.now()-lookedAt<5000)return;
 lookedAt=Date.now();
 const [gmail,resend,ebay,stockx]=await Promise.all([saved('gmail'),saved('resend'),saved('ebay'),saved('stockx')]);
 Object.assign(env,{GMAIL:gmail,EBAY:ebay,STOCKX:stockx});
 // Resend's shared sender delivers only to the address its account belongs to.
 if(resend)Object.assign(env,{RESEND_API_KEY:resend.key,EMAIL_FROM:'Shoe Deal Watcher <onboarding@resend.dev>',INBOX:resend.user});
 const inbox=gmail?.user??resend?.user;
 if(inbox)await db.prepare('UPDATE watches SET email_verified=1 WHERE email=? AND email_verified=0').bind(inbox).run();
}
const server=Bun.serve({port:Number(process.env.PORT??3000),hostname:'127.0.0.1',idleTimeout:255,async fetch(request){try{const file=new URL(request.url).pathname.slice(1);if(icons.has(file))return new Response(Bun.file(`public/icons/${file}`));await connectAccounts();return await handle(request,env,clientCode);}catch(e){console.error(e);return Response.json({error:'Something went wrong. Please try again.'},{status:500});}}});console.log(`Deal Watcher: ${server.url}`);

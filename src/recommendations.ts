import type { Env } from './types';
import { refused } from './mailer';
// Email about the same shoe again only when it is at least $1 cheaper than the
// last email said, or when that email is a month old.
export const repeatAfterDays = 30;
export const repeatCutoff = () => new Date(Date.now() - repeatAfterDays * 86400000).toISOString();
const minimumDrop = 100;
export interface Receipt {shoe_key:string;status:string;job_id:string|null;price:number|null;sent_at:string|null;created_at:string;}
export async function receiptsFor(env:Env,emailHash:string,exceptJob=''){
 const rows=(await env.DB.prepare("SELECT shoe_key,status,job_id,price,sent_at,created_at FROM recommendation_receipts WHERE email_hash=? AND (status='sent' OR job_id IS NULL OR job_id!=?)").bind(emailHash,exceptJob).all<Receipt>()).results;
 return new Map(rows.map(r=>[r.shoe_key,r]));
}
export function alreadyTold(receipt:Receipt|undefined,price:number){
 if(!receipt)return false;
 // Another email about this shoe is on its way, or predates recorded prices.
 if(receipt.status==='reserved'||receipt.price===null)return true;
 return price>receipt.price-minimumDrop&&(receipt.sent_at??receipt.created_at)>=repeatCutoff();
}
export async function reserveRecommendation(env:Env,emailHash:string,key:string,jobId:string,price:number){
 const now=new Date().toISOString();
 // One atomic statement. The previous email's price is kept so that a refused
 // send can put it back.
 await env.DB.prepare(`INSERT INTO recommendation_receipts(email_hash,shoe_key,status,job_id,created_at,price) VALUES(?,?,'reserved',?,?,?)
  ON CONFLICT(email_hash,shoe_key) DO UPDATE SET status='reserved',job_id=excluded.job_id,created_at=excluded.created_at,price=excluded.price,sent_at=NULL,
   prior_price=recommendation_receipts.price,prior_sent_at=COALESCE(recommendation_receipts.sent_at,recommendation_receipts.created_at)
  WHERE recommendation_receipts.status!='reserved' AND (recommendation_receipts.job_id IS NULL OR recommendation_receipts.job_id!=excluded.job_id) AND recommendation_receipts.price IS NOT NULL
   AND (excluded.price<=recommendation_receipts.price-${minimumDrop} OR COALESCE(recommendation_receipts.sent_at,recommendation_receipts.created_at)<?)`).bind(emailHash,key,jobId,now,price,repeatCutoff()).run();
 const row=await env.DB.prepare('SELECT status,job_id FROM recommendation_receipts WHERE email_hash=? AND shoe_key=?').bind(emailHash,key).first<{status:string;job_id:string|null}>();
 return row?.job_id===jobId&&row.status!=='sent';
}
export async function releaseUnsentRecommendations(env:Env,jobId:string){
 // A known rejection or no provider attempt is safe to release. A crash or
 // timeout can mean the provider accepted the message: keep that receipt uncertain.
 const job=await env.DB.prepare('SELECT attempts,error FROM digest_jobs WHERE id=?').bind(jobId).first<{attempts:number;error:string|null}>();
 if(!job?.attempts||refused(job.error)){
  await env.DB.prepare("UPDATE recommendation_receipts SET status='sent',price=prior_price,sent_at=prior_sent_at,job_id=NULL,prior_price=NULL,prior_sent_at=NULL WHERE job_id=? AND status='reserved' AND prior_price IS NOT NULL").bind(jobId).run();
  await env.DB.prepare("DELETE FROM recommendation_receipts WHERE job_id=? AND status='reserved'").bind(jobId).run();
 }
 else await env.DB.prepare("UPDATE recommendation_receipts SET status='uncertain' WHERE job_id=? AND status='reserved'").bind(jobId).run();
}

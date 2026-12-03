import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const BUSINESS='3fe4c82d-a659-406b-b290-32d8a49f2bdf';
Deno.serve(async req=>{
 if(req.method!=='POST')return new Response('Method not allowed',{status:405});
 const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 const key=await admin.rpc('viae_email_worker_key');
 if(key.error||!key.data||req.headers.get('x-viae-worker')!==key.data)return new Response('Unauthorized',{status:401});
 const json=(data:unknown)=>Response.json(data,{headers:{'Cache-Control':'no-store'}});
 await admin.from('viae_email_jobs').update({status:'failed',last_error:'Delivery worker stopped during the final attempt. Review before retrying.',locked_until:null}).eq('status','processing').gte('attempts',5).lt('locked_until',new Date().toISOString());
 const gmail=await admin.from('viae_gmail_connections').select('google_email').eq('business_id',BUSINESS).maybeSingle();
 if(!gmail.data)return json({waitingForGmail:true,processed:0});
 const claim=await admin.rpc('claim_viae_email_jobs');if(claim.error)return json({error:'Could not claim delivery jobs'});
 const config=await admin.rpc('viae_sandbox_credentials');let sent=0,failed=0;
 for(const job of claim.data||[]){
  try{
   let name='notify-viae-enquiry',body:any={submissionId:job.reference_id},headers:any={'Content-Type':'application/json'};
   if(job.kind==='customer_order'){name='viae-web-checkout';body={action:'delivery',orderId:job.reference_id};headers['x-viae-worker']=key.data;}
   if(job.kind==='sandbox_order'){
    const order=await admin.from('viae_sandbox_orders').select('paypal_order_id,capture_id').eq('id',job.reference_id).single();
    if(order.error||!order.data.capture_id)throw new Error('Verified payment not found; no delivery made');
    if(!config.data?.access)throw new Error('Private checkout configuration unavailable');
    name='viae-sandbox-checkout';body={action:'delivery',orderId:order.data.paypal_order_id};headers['x-viae-test-key']=config.data.access;headers['x-viae-worker']=key.data;
   }
   const response=await fetch(Deno.env.get('SUPABASE_URL')+'/functions/v1/'+name,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});
   const result=await response.json();if(!response.ok||result.error||['sandbox_order','customer_order'].includes(job.kind)&&!result.emailAccepted)throw new Error(result.error||result.emailError||'Email not accepted');
   await admin.from('viae_email_jobs').update({status:'sent',last_error:null,locked_until:null,updated_at:new Date().toISOString()}).eq('id',job.id);sent++;
  }catch(error){
   const message=error instanceof Error?error.message:'Email delivery failed';
   const terminal=job.attempts>=5;
   await admin.from('viae_email_jobs').update({status:terminal?'failed':'retry',last_error:message.slice(0,500),locked_until:null,next_attempt_at:new Date(Date.now()+[1,5,15,60,240][Math.min(job.attempts-1,4)]*60000).toISOString(),updated_at:new Date().toISOString()}).eq('id',job.id);failed++;
  }
 }
 return json({sent,failed,processed:claim.data?.length||0});
});

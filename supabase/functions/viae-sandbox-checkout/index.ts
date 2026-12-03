import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.4";

import {sendViaeGmail} from '../_shared/viae-email.ts';
const BUSINESS="3fe4c82d-a659-406b-b290-32d8a49f2bdf";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type, authorization, apikey, x-client-info, x-viae-test-key","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const hash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)))).map(x=>x.toString(16).padStart(2,"0")).join("");
const check=(error:any)=>{if(error)throw new Error(error.message||"Database operation failed");};

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const config=await admin.rpc("viae_sandbox_credentials");check(config.error);
  const body=await req.json();
  if(body.action==='session'){
   const authorization=req.headers.get('authorization')||'';
   const user=await admin.auth.getUser(authorization.replace(/^Bearer /i,''));
   if(user.error||!user.data.user)return json({error:'Sign in to MIK first'},401);
   const scoped=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}}});
   const member=await scoped.rpc('is_business_member',{p_business_id:BUSINESS});
   const platform=await scoped.rpc('is_platform_admin');
   if(member.data!==true&&platform.data!==true)return json({error:'VIAE team access required'},403);
   const raw=Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,'0')).join('');
   const saved=await admin.from('viae_sandbox_sessions').insert({token_hash:await hash(raw),expires_at:new Date(Date.now()+3600000).toISOString(),created_by:user.data.user.id});check(saved.error);
   return json({access:raw});
  }
  const access=req.headers.get('x-viae-test-key')||'';
  if(!config.data?.access)return json({error:'Private test access is not configured'},503);
  if(access!==config.data.access){
   const session=await admin.from('viae_sandbox_sessions').select('expires_at').eq('token_hash',await hash(access)).gt('expires_at',new Date().toISOString()).maybeSingle();
   if(session.error||!session.data)return json({error:'Private test access required. Open the test from MIK.'},403);
  }
  if(body.action==="status"){
   const gmail=await admin.from('viae_gmail_connections').select('google_email').eq('business_id',BUSINESS).maybeSingle();
   const products=await admin.from("viae_design_catalogue").select("id,catalogue_code,title,digital_price_php,digital_price_usd_override,source_metadata").eq("business_id",BUSINESS).eq("website_status","published").eq("digital_enabled",true);check(products.error);
   return json({mode:"sandbox",clientId:config.data.client_id,emailConfigured:!!gmail.data,products:products.data.filter(p=>p.digital_price_php&&p.source_metadata?.private_master_ready).map(({source_metadata,...p})=>({...p,fileCount:source_metadata.master_files?.length||0}))});
  }
  let accessToken='';
  const paypal=async(path:string,options:RequestInit={})=>{
   if(!accessToken){const auth=await fetch("https://api-m.sandbox.paypal.com/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+btoa(config.data.client_id+":"+config.data.client_secret),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});const token=await auth.json();if(!auth.ok||!token.access_token)throw new Error("PayPal sandbox credentials were rejected");accessToken=token.access_token;}
   const response=await fetch("https://api-m.sandbox.paypal.com"+path,{...options,headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json",...options.headers}});
   const value=await response.json();if(!response.ok)throw new Error("PayPal sandbox: "+(value.details?.[0]?.issue||value.name||response.status));return value;
  };
  if(body.action==="create"){
   const currency=body.currency==="USD"?"USD":"PHP";
   const product=await admin.from("viae_design_catalogue").select("id,catalogue_code,title,digital_price_php,digital_price_usd_override,source_metadata").eq("business_id",BUSINESS).eq("id",body.productId).eq("website_status","published").eq("digital_enabled",true).single();check(product.error);
   const p=product.data;const amount=currency==="PHP"?p.digital_price_php:p.digital_price_usd_override;
   if(!amount||!p.source_metadata?.private_master_ready||!p.source_metadata.master_files?.length)return json({error:"A confirmed price and private files are required for this item/currency"},409);
   for(const f of p.source_metadata.master_files){const exists=await admin.storage.from("viae-catalogue-files").createSignedUrl(f.storage_key,60);check(exists.error);}
   const id=crypto.randomUUID();
   const order=await paypal("/v2/checkout/orders",{method:"POST",headers:{"PayPal-Request-Id":id},body:JSON.stringify({intent:"CAPTURE",purchase_units:[{reference_id:id,description:"VIAE SANDBOX TEST - "+p.title,custom_id:id,amount:{currency_code:currency,value:Number(amount).toFixed(2)}}]})});
   const saved=await admin.from("viae_sandbox_orders").insert({id,paypal_order_id:order.id,currency,amount,items:[{id:p.id,code:p.catalogue_code,title:p.title,quantity:1,files:p.source_metadata.master_files}]});check(saved.error);
   return json({id:order.id,amount,currency,approvalUrl:order.links?.find((l:any)=>l.rel==="approve")?.href});
  }
  if(!["capture","delivery","orders"].includes(body.action))return json({error:"Unknown action"},400);
  if(body.action==="orders"){
   const rows=await admin.from("viae_sandbox_orders").select("id,paypal_order_id,currency,amount,status,email_id,email_error,created_at,paid_at").order("created_at",{ascending:false}).limit(20);check(rows.error);return json({orders:rows.data});
  }
  const saved=await admin.from("viae_sandbox_orders").select("*").eq("paypal_order_id",body.orderId).single();check(saved.error);let order=saved.data;
  if(!order.capture_id){
   if(body.action!=="capture")return json({error:"Payment has not been captured"},409);
   // Read first so a retry recovers a capture that succeeded before a network failure.
   let paid=await paypal("/v2/checkout/orders/"+encodeURIComponent(body.orderId));
   if(paid.status!=="COMPLETED")paid=await paypal("/v2/checkout/orders/"+encodeURIComponent(body.orderId)+"/capture",{method:"POST",headers:{"PayPal-Request-Id":"capture-"+order.id},body:"{}"});
   const captures=paid.purchase_units?.flatMap((p:any)=>p.payments?.captures||[])||[];
   if(paid.status!=="COMPLETED"||captures.length!==1||captures[0].status!=="COMPLETED"||captures[0].amount.currency_code!==order.currency||Number(captures[0].amount.value)!==Number(order.amount))return json({error:"Payment is not confirmed. No files released."},409);
   const result=await admin.from("viae_sandbox_orders").update({capture_id:captures[0].id,status:"paid",paid_at:new Date().toISOString()}).eq("id",order.id).select().single();check(result.error);order=result.data;
  }
  if(!order.delivery){
   const files=order.items.flatMap((i:any)=>i.files);const delivery=[];
   for(const file of files){
    const raw=Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,"0")).join("");
    const filename=String(file.file).split(/[\\/]/).pop();
    const grant=await admin.from("viae_customer_downloads").insert({business_id:BUSINESS,token_hash:await hash(raw),relative_path:file.storage_key,file_name:filename,test_mode:true,payment_verified:true,expires_at:new Date(Date.now()+7*86400000).toISOString(),download_limit:10});check(grant.error);
    delivery.push({name:filename,url:Deno.env.get("SUPABASE_URL")+"/functions/v1/viae-customer-download?token="+raw,bytes:file.bytes,key:file.storage_key});
   }
   const updated=await admin.from("viae_sandbox_orders").update({delivery}).eq("id",order.id).select().single();check(updated.error);order=updated.data;
  }
  if(!order.email_id&&body.action==='delivery'){
   const workerKey=await admin.rpc('viae_email_worker_key');
   if(!workerKey.data||req.headers.get('x-viae-worker')!==workerKey.data)return json({error:'Server delivery access required'},403);
   let emailError="Email service is not configured";
   const gmail=await admin.from('viae_gmail_connections').select('google_email').eq('business_id',BUSINESS).maybeSingle();
   if(gmail.data){
    const termsResponse=await fetch("https://viaeph.com/viae-studio/VIAE-Purchase-Terms-v1.md");
    if(!termsResponse.ok)throw new Error("Purchase terms could not be loaded");
    const terms=await termsResponse.text();
    const attachments:any[]=[{filename:"VIAE-Purchase-Terms-v1.md",content:btoa(String.fromCharCode(...new TextEncoder().encode(terms)))}];
    // Email providers impose attachment limits. Large purchases use the same private file downloads.
    const bytes=order.delivery.reduce((n:number,f:any)=>n+Number(f.bytes||0),0);
    if(bytes<15_000_000){for(const f of order.delivery){const data=await admin.storage.from("viae-catalogue-files").download(f.key);check(data.error);const a=new Uint8Array(await data.data.arrayBuffer());let bin="";for(let i=0;i<a.length;i+=8192)bin+=String.fromCharCode(...a.subarray(i,i+8192));attachments.push({filename:f.name,content:btoa(bin)});}}
    const result=await sendViaeGmail(admin,{to:["viaeph@gmail.com"],subject:"[TEST ONLY] VIAE paid order "+order.id.slice(0,8),text:["SANDBOX TEST - no real payment and excluded from real sales.",...order.items.map((i:any)=>i.code+" - "+i.title),order.currency+" "+order.amount,"Payment capture: "+order.capture_id,"Your working files (private links expire in 7 days):",...order.delivery.map((f:any)=>f.name+"\n"+f.url),"Purchase terms are attached."].join("\n\n"),attachments});
    const u=await admin.from("viae_sandbox_orders").update({email_id:result.id,email_error:null,status:"email_submitted"}).eq("id",order.id).select().single();check(u.error);order=u.data;emailError="";
   }
   if(emailError){const u=await admin.from("viae_sandbox_orders").update({email_error:emailError}).eq("id",order.id);check(u.error);order.email_error=emailError;}
  }
  return json({mode:"sandbox",paid:true,orderId:order.paypal_order_id,captureId:order.capture_id,files:order.delivery.map(({key,...f}:any)=>f),termsUrl:"https://viaeph.com/viae-studio/VIAE-Purchase-Terms-v1.md",emailAccepted:!!order.email_id,emailQueued:!order.email_id,emailError:order.email_error||null});
 }catch(error){console.error("VIAE sandbox operation failed",error instanceof Error?error.message:"Unknown error");return json({error:error instanceof Error?error.message:"Test checkout failed"},500);}
});

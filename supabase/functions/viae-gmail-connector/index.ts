import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import {VIAE_BUSINESS as BUSINESS,VIAE_EMAIL,enc,seal,sendViaeGmail} from '../_shared/viae-email.ts';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, GET, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});
const redirect=(ok:boolean,message='')=>{const to=new URL('https://mik-inventory.vercel.app/');to.searchParams.set('viae_gmail',ok?'connected':'error');if(message)to.searchParams.set('viae_gmail_message',message.slice(0,200));return new Response(null,{status:303,headers:{Location:to.toString(),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});};
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 const redirectUri=Deno.env.get('SUPABASE_URL')+'/functions/v1/viae-drive-oauth-callback';
 try{
  if(req.method==='GET'){
   const url=new URL(req.url),state=url.searchParams.get('state')||'';
   const claimed=await admin.from('viae_gmail_oauth_states').delete().eq('state',state).gte('created_at',new Date(Date.now()-600000).toISOString()).select().maybeSingle();
   if(claimed.error||!claimed.data)throw new Error('Google approval expired. Start again from MIK.');
   const flow=claimed.data;
   const member=await admin.from('business_memberships').select('role').eq('business_id',BUSINESS).eq('user_id',flow.user_id).maybeSingle();
   if(member.data?.role!=='owner')throw new Error('An active VIAE owner must connect Gmail.');
   if(url.searchParams.get('error'))throw new Error('Gmail access was not approved.');
   const code=url.searchParams.get('code');if(!code)throw new Error('Google returned no approval code.');
   const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:Deno.env.get('GOOGLE_CLIENT_ID')!,client_secret:Deno.env.get('GOOGLE_CLIENT_SECRET')!,code,code_verifier:flow.code_verifier,redirect_uri:redirectUri,grant_type:'authorization_code'})});
   const token=await response.json();if(!response.ok||!token.refresh_token)throw new Error('Google did not provide offline email access. Reconnect and approve access.');
   if(!String(token.scope).split(' ').includes('https://www.googleapis.com/auth/gmail.send'))throw new Error('Email sending permission was not approved.');
   const identity=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token}});const user=await identity.json();
   if(!identity.ok||user.email_verified!==true||String(user.email).toLowerCase()!==VIAE_EMAIL)throw new Error('Connect using '+VIAE_EMAIL+'.');
   const key=await admin.rpc('viae_google_drive_encryption_key');if(key.error||!key.data)throw new Error('Private email storage is unavailable.');
   const saved=await admin.from('viae_gmail_connections').upsert({business_id:BUSINESS,google_email:VIAE_EMAIL,encrypted_refresh_token:await seal(token.refresh_token,key.data),granted_scopes:token.scope,connected_by:flow.user_id,connected_at:new Date().toISOString(),last_error:null});if(saved.error)throw saved.error;
   return redirect(true);
  }
  if(req.method!=='POST')return json({error:'Method not allowed'},405);
  const token=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'');const auth=await admin.auth.getUser(token);if(auth.error||!auth.data.user)return json({error:'Sign in to MIK first.'},401);
  const member=await admin.from('business_memberships').select('role').eq('business_id',BUSINESS).eq('user_id',auth.data.user.id).maybeSingle();
  if(member.data?.role!=='owner')return json({error:'Only a VIAE owner can manage outgoing email.'},403);
  const body=await req.json();
  if(body.action==='status'){const c=await admin.from('viae_gmail_connections').select('google_email,connected_at,last_error,last_sent_at').eq('business_id',BUSINESS).maybeSingle();if(c.error)throw c.error;const jobs=await admin.from('viae_email_jobs').select('status,last_error').eq('business_id',BUSINESS);return json({connected:!!c.data,...c.data,queued:jobs.data?.filter(j=>['queued','processing','retry'].includes(j.status)).length||0,failed:jobs.data?.filter(j=>j.status==='failed').length||0,lastDeliveryError:jobs.data?.find(j=>j.status==='failed')?.last_error||null});}
  if(body.action==='start'){
   if(!Deno.env.get('GOOGLE_CLIENT_ID')||!Deno.env.get('GOOGLE_CLIENT_SECRET'))return json({error:'Secure Google settings are missing.'},503);
   const state='gm_'+enc(crypto.getRandomValues(new Uint8Array(32))),verifier=enc(crypto.getRandomValues(new Uint8Array(48)));
   const saved=await admin.from('viae_gmail_oauth_states').insert({state,code_verifier:verifier,user_id:auth.data.user.id});if(saved.error)throw saved.error;
   const params=new URLSearchParams({client_id:Deno.env.get('GOOGLE_CLIENT_ID')!,redirect_uri:redirectUri,response_type:'code',scope:'openid email https://www.googleapis.com/auth/gmail.send',access_type:'offline',prompt:'consent',login_hint:VIAE_EMAIL,state,code_challenge:enc(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))),code_challenge_method:'S256'});
   return json({authUrl:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
  }
  if(body.action==='retry'){const r=await admin.from('viae_email_jobs').update({status:'retry',attempts:0,next_attempt_at:new Date().toISOString(),locked_until:null,last_error:null}).eq('business_id',BUSINESS).eq('status','failed');if(r.error)throw r.error;return json({queued:true});}
  if(body.action==='test')return json({sent:true,...await sendViaeGmail(admin,{to:[VIAE_EMAIL],subject:'[VIAE TEST] Gmail connection is working',text:'This test confirms MIK can send email through VIAE Gmail. No payment or real sale was created.'})});
  return json({error:'Unknown email action'},400);
 }catch(error){const message=error instanceof Error?error.message:'Gmail setup failed.';console.error('VIAE Gmail operation failed',message);return req.method==='GET'?redirect(false,message):json({error:message},500);}
});

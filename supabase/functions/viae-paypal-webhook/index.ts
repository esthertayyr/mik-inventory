import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
Deno.serve(async req=>{
 if(req.method!=='POST')return new Response('Method not allowed',{status:405});
 const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 try{
 const config=await admin.rpc('viae_live_checkout_config');if(!config.data?.webhook_id)return new Response('Not configured',{status:503});
 const event=await req.json();
 const tokenResponse=await fetch('https://api-m.paypal.com/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+btoa(config.data.client_id+':'+config.data.client_secret),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials'});const token=await tokenResponse.json();if(!tokenResponse.ok)throw new Error('PayPal authentication failed');
 const verified=await fetch('https://api-m.paypal.com/v1/notifications/verify-webhook-signature',{method:'POST',headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'},body:JSON.stringify({auth_algo:req.headers.get('paypal-auth-algo'),cert_url:req.headers.get('paypal-cert-url'),transmission_id:req.headers.get('paypal-transmission-id'),transmission_sig:req.headers.get('paypal-transmission-sig'),transmission_time:req.headers.get('paypal-transmission-time'),webhook_id:config.data.webhook_id,webhook_event:event})});
 if(!verified.ok||(await verified.json()).verification_status!=='SUCCESS')return new Response('Invalid signature',{status:401});
 const logged=await admin.from('viae_paypal_webhook_events').select('processed_at').eq('id',event.id).maybeSingle();if(logged.data?.processed_at)return Response.json({received:true});
 await admin.from('viae_paypal_webhook_events').upsert({id:event.id,event_type:event.event_type},{onConflict:'id',ignoreDuplicates:true});
 const paypalId=event.resource?.supplementary_data?.related_ids?.order_id||(event.event_type==='CHECKOUT.ORDER.APPROVED'?event.resource?.id:null);
 let query=admin.from('viae_web_orders').select('id').eq('test_mode',false);
 if(paypalId)query=query.eq('paypal_order_id',paypalId);else if(event.resource?.id)query=query.eq('capture_id',event.resource?.supplementary_data?.related_ids?.capture_id||event.resource.id);else throw new Error('Missing PayPal reference');
 const found=await query.maybeSingle();if(found.error)throw found.error;
 if(found.data){
 if(['PAYMENT.CAPTURE.COMPLETED','CHECKOUT.ORDER.APPROVED'].includes(event.event_type)){
 const key=await admin.rpc('viae_email_worker_key');const recovered=await fetch(Deno.env.get('SUPABASE_URL')+'/functions/v1/viae-web-checkout',{method:'POST',headers:{'Content-Type':'application/json','x-viae-worker':key.data},body:JSON.stringify({action:'recover',orderId:found.data.id})});if(!recovered.ok)throw new Error('Payment recovery pending');
 }else if(['PAYMENT.CAPTURE.REFUNDED','PAYMENT.CAPTURE.REVERSED'].includes(event.event_type)){
 await admin.from('viae_web_orders').update({status:'payment_reversed',bank_confirmed:false}).eq('id',found.data.id);
 await admin.from('viae_customer_downloads').update({revoked_at:new Date().toISOString()}).eq('web_order_id',found.data.id);
 }
 }
 await admin.from('viae_paypal_webhook_events').update({processed_at:new Date().toISOString(),last_error:null}).eq('id',event.id);
 return Response.json({received:true});
 }catch(e){console.error('PayPal webhook needs retry',e instanceof Error?e.message:'unknown');return new Response('Retry required',{status:503});}
});

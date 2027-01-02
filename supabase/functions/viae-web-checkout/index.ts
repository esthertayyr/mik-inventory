import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {sendViaeGmail} from '../_shared/viae-email.ts';
import {resolveCatalogueBundle} from '../_shared/viae-bundle-files.ts';
import {withDriveIds,workingFileKey} from '../_shared/viae-drive.ts';
import {createDelivery,LINK_DAYS} from '../_shared/viae-delivery.ts';
const BUSINESS='3fe4c82d-a659-406b-b290-32d8a49f2bdf';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, authorization, apikey, x-viae-test-key, x-viae-worker','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(v:unknown,s=200)=>Response.json(v,{status:s,headers:{...cors,'Cache-Control':'no-store'}});
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const check=(e:any)=>{if(e)throw new Error(e.message);};
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,'0')).join('');
const base64=(a:Uint8Array)=>{let b='';for(let i=0;i<a.length;i+=8192)b+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(b);};
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 try{
 const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 const body=await req.json();const live=await admin.rpc('viae_live_checkout_config');check(live.error);
 let config=live.data,test=false;
 const access=req.headers.get('x-viae-test-key');
 if(access){const sandbox=await admin.rpc('viae_sandbox_credentials');const session=await admin.from('viae_sandbox_sessions').select('expires_at').eq('token_hash',await hash(access)).gt('expires_at',new Date().toISOString()).maybeSingle();if(access!==sandbox.data?.access&&!session.data)return json({error:'Private test access expired'},403);config={...sandbox.data,enabled:true};test=true;}
 if(body.action==='config')return json({enabled:!!config?.enabled,clientId:config?.enabled?config.client_id:null,testMode:test});
 const paypal=async(path:string,options:RequestInit={})=>{
 const host=test?'https://api-m.sandbox.paypal.com':'https://api-m.paypal.com';
 const auth=await fetch(host+'/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+btoa(config.client_id+':'+config.client_secret),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials'});const token=await auth.json();if(!auth.ok)throw new Error('PayPal connection unavailable');
 const r=await fetch(host+path,{...options,headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json',...options.headers}});const data=await r.json();if(!r.ok)throw new Error('PayPal: '+(data.details?.[0]?.issue||data.name||r.status));return data;};
 if(body.action==='prepare'||body.action==='quote'){
 const dryRun=body.action==='quote';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(body.email||''))||String(body.email).length>120||!String(body.name||'').trim()||body.emailConfirmed!==true||body.termsAccepted!==true)return json({error:'Enter a valid email and confirm your email address and purchase terms.'},400);
 if(!['PH','INT'].includes(body.market)||!Array.isArray(body.items)||!body.items.length||body.items.length>100||!/^[-a-f0-9]{36}$/i.test(body.id)||!/^[-a-f0-9]{64}$/i.test(body.buyerKey))return json({error:'Invalid order details'},400);
 if(test&&body.email.toLowerCase()!=='viaeph@gmail.com')return json({error:'Private tests send only to VIAE'},400);
 const previous=dryRun?{data:null,error:null}:await admin.from('viae_web_orders').select('*').eq('id',body.id).maybeSingle();check(previous.error);
 if(previous.data){if(previous.data.buyer_key_hash!==await hash(body.buyerKey))return json({error:'Order access denied'},403);return json({orderId:previous.data.id,amount:previous.data.amount,currency:previous.data.currency,status:previous.data.status,manual:previous.data.status==='quote_required',promoCode:previous.data.promo_code,discount:Math.max(Number(previous.data.promo_discount||0),Number(previous.data.quantity_discount||0)),subtotal:previous.data.subtotal});}
 const settings=await admin.from('viae_commerce_settings').select('international_pricing').eq('business_id',BUSINESS).single();check(settings.error);
 const items=[];const seen=new Set();let subtotal=0,eligible=0,eligibleTotal=0,manual=false;
 for(const selection of body.items){
 if(!['digital','printed'].includes(selection.format)||!Number.isInteger(selection.quantity)||selection.quantity<1||selection.quantity>1000)return json({error:'Invalid item quantity or format'},400);
 const key=selection.code+'/'+selection.format;if(seen.has(key))return json({error:'Duplicate item; update its quantity instead'},400);seen.add(key);
 const row=await admin.from('viae_design_catalogue').select('*').eq('business_id',BUSINESS).eq('catalogue_code',selection.code).eq('website_status','published').single();check(row.error);const p=row.data;
 if(!p[selection.format+'_enabled'])return json({error:'This format is no longer available'},409);
 const php=Number(p[selection.format+'_price_php']||0);let price=php;
 if(body.market==='INT'&&php>0){const usd=await admin.rpc('viae_usd_price',{p_php:php,p_override:selection.format==='digital'?p.digital_price_usd_override:null});check(usd.error);price=Number(usd.data);}
 if(selection.format==='printed'||!price)manual=true;
 const hosted=p.category==='Generator'&&p.source_metadata?.purchase_fulfilment==='member_licence_activation';
 if(hosted&&selection.quantity!==1)return json({error:'Choose one licence per generator for your member account.'},400);
 const resolved=selection.format==='digital'?await resolveCatalogueBundle(admin,p):{files:[],components:[]};
 const files=await withDriveIds(admin,resolved.files);
 if(selection.format==='digital'&&(!p.source_metadata?.private_master_ready||!files.length))manual=true;
 if(selection.format==='digital')for(const file of files){if(!workingFileKey(file))manual=true;}
 subtotal+=price*selection.quantity;
 if(p.category!=='Generators'&&p.category!=='Generator'){eligible+=selection.quantity;eligibleTotal+=price*selection.quantity;}
 items.push({id:p.id,purchaseKind:hosted?'generator_licence':'file',generatorFamily:hosted?p.source_metadata.generator_family:null,code:p.catalogue_code,title:p.display_title||p.title,format:selection.format,quantity:selection.quantity,pricePhp:php,price,files:selection.format==='digital'?files:[],bundleComponents:resolved.components,fulfilment:p.source_metadata?.purchase_fulfilment||null});
 }
 if(eligible>=5)manual=true;
 const discount=eligible>=3&&eligible<5?Math.round(eligibleTotal*5)/100:0;const amount=Math.round((subtotal-discount)*100)/100;
 if(amount<=0&&!manual)return json({error:'Please contact VIAE for this quote.'},409);
 if(dryRun)return json({amount,currency:body.market==='PH'?'PHP':'USD',manual,status:'quote',items:items.map(i=>({code:i.code,purchaseKind:i.purchaseKind,price:i.price,quantity:i.quantity}))});
 const saved=await admin.rpc('create_viae_promoted_web_order',{p_code:body.promoCode||null,p_order:{id:body.id,business_id:BUSINESS,buyer_key_hash:await hash(body.buyerKey),name:body.name.trim().slice(0,120),email:body.email.trim().toLowerCase(),phone:String(body.phone||'').slice(0,80),market:body.market,currency:body.market==='PH'?'PHP':'USD',amount,subtotal,quantity_discount:discount,php_per_usd:settings.data.international_pricing.php_per_usd,items,method:body.market==='PH'&&body.paymentMethod!=='PayPal'?'Maya':'PayPal',test_mode:test,checkout_consent:{email:body.email.trim().toLowerCase(),emailConfirmed:true,termsAccepted:true,termsVersion:'2026-12-04-v1.1',commercialLicenseIncluded:true,confirmedAt:new Date().toISOString(),emailConfirmationText:'I have checked my email address. VIAE is not responsible for failed delivery caused by an incorrect email address I provide.'},status:manual?'quote_required':'awaiting_payment'}});if(saved.error)return json({error:saved.error.message},400);
 const notice=await admin.from('viae_form_submissions').insert({id:body.id,business_id:BUSINESS,form_type:'print_service',name:body.name.trim(),email:body.email.trim(),phone:body.phone||'',subject:(test?'[TEST] ':'')+(manual?'Order quote required':'Website checkout started'),message:items.map(i=>i.code+' / '+i.title+' / '+i.format+' / '+i.quantity).join('\n'),details:{source:'website_checkout',webOrderId:body.id,emailConfirmed:true,emailConfirmationText:'I have checked my email address. VIAE is not responsible for failed delivery caused by an incorrect email address I provide.',termsAccepted:true,termsVersion:'2026-12-04-v1.1',commercialLicenseIncluded:true,requiresManualConfirmation:manual,address:String(body.address||'').slice(0,1000),testMode:test}});check(notice.error);
 return json({orderId:body.id,amount:saved.data.amount,promoCode:saved.data.promo_code,discount:Math.max(Number(saved.data.promo_discount),discount),subtotal,currency:body.market==='PH'?'PHP':'USD',manual,status:manual?'quote_required':'awaiting_payment'});
 }
 let order:any;
 const worker=['delivery','recover'].includes(body.action);
 const staff=['confirm_payment','confirm_maya','resend_files'].includes(body.action);let staffId='';
 if(staff){const authorization=req.headers.get('authorization')||'';const user=await admin.auth.getUser(authorization.replace(/^Bearer /i,''));if(user.error||!user.data.user)return json({error:'Sign in to MIK first'},401);const scoped=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}}});const permission=await scoped.rpc('has_shop_permission',{p_business_id:BUSINESS,p_permission:'sales'});if(permission.data!==true)return json({error:'VIAE sales access required'},403);staffId=user.data.user.id;}
 if(worker){const key=await admin.rpc('viae_email_worker_key');if(req.headers.get('x-viae-worker')!==key.data||!key.data)return json({error:'Server access required'},403);}
 const saved=await admin.from('viae_web_orders').select('*').eq('id',body.orderId).single();if(saved.error)return json({error:'Order not found'},404);order=saved.data;
 if(!worker&&!staff&&(typeof body.buyerKey!=='string'||order.buyer_key_hash!==await hash(body.buyerKey)))return json({error:'Order access denied'},403);
 if(!worker&&!staff&&order.test_mode!==test)return json({error:'Checkout mode mismatch'},403);
 if(body.action==='resend_files'){const restarted=await admin.rpc('restart_viae_delivery',{p_order:order.id,p_user:staffId,p_revision:Number(body.revision)});if(restarted.error)return json({error:restarted.error.message},409);return json({queued:true});}
 if(staff){if(!['Maya','PayPal'].includes(order.method)||!['proof_review','receipt_accepted','delivered','paid'].includes(order.status))return json({error:'A payment receipt is required first'},409);const update=await admin.from('viae_web_orders').update({bank_confirmed:true,bank_confirmed_at:new Date().toISOString(),payment_accepted_at:order.payment_accepted_at||new Date().toISOString(),evidence_source:order.evidence_source||(order.method==='PayPal'?'paypal_manual_confirmation':'maya_manual_confirmation'),status:order.email_id?'delivered':'paid'}).eq('id',order.id);check(update.error);if(!order.test_mode){const sale=await admin.rpc('record_viae_web_sale',{p_order:order.id});check(sale.error);}const q=await admin.from('viae_email_jobs').upsert({business_id:BUSINESS,kind:'customer_order',reference_id:order.id},{onConflict:'kind,reference_id',ignoreDuplicates:true});check(q.error);return json({confirmed:true});}
 if(['create','capture','recover'].includes(body.action)&&order.promo_id&&new Date(order.promo_expires_at).getTime()<Date.now())return json({error:'This checkout expired. Please start a new checkout.'},409);
 if(body.action==='create'){
 if(!config?.enabled)return json({error:'PayPal checkout is being prepared. Please contact VIAE.'},503);
 if(!['PH','INT'].includes(order.market)||order.status==='quote_required'||order.payment_accepted_at||order.method!=='PayPal')return json({error:'This order needs manual confirmation'},409);
 if(!order.paypal_order_id){const payment=await paypal('/v2/checkout/orders',{method:'POST',headers:{'PayPal-Request-Id':'viae-'+order.id},body:JSON.stringify({intent:'CAPTURE',purchase_units:[{reference_id:order.id,custom_id:order.id,description:(test?'TEST / ':'')+'VIAE digital files',...(!test?{payee:{email_address:'viaeph@gmail.com'}}:{}),amount:{currency_code:order.currency,value:Number(order.amount).toFixed(2)}}]})});const u=await admin.from('viae_web_orders').update({paypal_order_id:payment.id}).eq('id',order.id);check(u.error);order.paypal_order_id=payment.id;}
 return json({id:order.paypal_order_id});
 }
 if(body.action==='capture'||body.action==='recover'){
 if(!config?.enabled||!['PH','INT'].includes(order.market)||order.method!=='PayPal'||!order.paypal_order_id||order.status==='quote_required')return json({error:'Order is not payable'},409);
 if(!order.capture_id){let paid=await paypal('/v2/checkout/orders/'+order.paypal_order_id);if(paid.status!=='COMPLETED')paid=await paypal('/v2/checkout/orders/'+order.paypal_order_id+'/capture',{method:'POST',headers:{'PayPal-Request-Id':'capture-'+order.id},body:'{}'});paid=await paypal('/v2/checkout/orders/'+order.paypal_order_id);const captures=paid.purchase_units?.flatMap((p:any)=>p.payments?.captures||[])||[];
 if(paid.purchase_units?.[0]?.custom_id!==order.id||paid.status!=='COMPLETED'||captures.length!==1||captures[0].status!=='COMPLETED'||captures[0].amount.currency_code!==order.currency||Number(captures[0].amount.value)!==Number(order.amount))return json({error:'Payment not confirmed. No files released.'},409);
 const u=await admin.from('viae_web_orders').update({capture_id:captures[0].id,status:'paid',bank_confirmed:true,evidence_source:'paypal_capture',payment_accepted_at:new Date().toISOString(),bank_confirmed_at:new Date().toISOString()}).eq('id',order.id).select().single();check(u.error);order=u.data;
 }
 if(!order.test_mode){const sale=await admin.rpc('record_viae_web_sale',{p_order:order.id});check(sale.error);}
 const queued=await admin.from('viae_email_jobs').upsert({business_id:BUSINESS,kind:'customer_order',reference_id:order.id},{onConflict:'kind,reference_id',ignoreDuplicates:true});check(queued.error);
 }
 if(body.action==='proof'){
 const payable=order.method==='Maya'?order.market==='PH':order.method==='PayPal'&&['PH','INT'].includes(order.market);
 if(!payable||order.status==='quote_required'||order.payment_accepted_at)return json({error:'This order cannot accept this screenshot'},409);
 const proof=await admin.from('viae_form_submissions').select('id,email,details,created_at').eq('id',body.submissionId).eq('business_id',BUSINESS).single();if(proof.error||proof.data.details?.orderRequestId!==order.id||proof.data.email.toLowerCase()!==order.email||!proof.data.details?.attachments?.length)return json({error:'Payment proof does not match this order'},400);
 const attachment=proof.data.details.attachments[0];const prefix=BUSINESS+'/'+proof.data.id+'/';if(typeof attachment.storage_path!=='string'||!attachment.storage_path.startsWith(prefix))return json({error:'Invalid receipt path'},400);
 const signed=await admin.storage.from('viae-enquiry-attachments').createSignedUrl(attachment.storage_path,180);check(signed.error);
 let review:any={accepted:false,issues:['server_review_unavailable']};
 try{const response=await fetch('https://viaeph.com/api/receipt-check',{method:'POST',headers:{'Content-Type':'application/json','x-viae-receipt-key':live.data.receipt_key},body:JSON.stringify({url:signed.data.signedUrl,amount:order.amount,createdAt:order.created_at,method:order.method,currency:order.currency}),signal:AbortSignal.timeout(115000)});if(response.ok)review=await response.json();}catch{/* safely retain for manual review */}
 // Each method has its own switch. PayPal receipts wait for staff until paypal_auto_accept is turned on.
 const autoAccept=order.method==='PayPal'?live.data.paypal_auto_accept===true:live.data.maya_auto_accept===true;
 const accepted=(test||autoAccept)&&review.accepted===true&&(!order.promo_id||new Date(order.promo_expires_at).getTime()>=Date.now());
 const u=await admin.from('viae_web_orders').update({status:accepted?'receipt_accepted':'proof_review',proof_submission_id:proof.data.id,receipt_review:review,receipt_reference:review.reference||null,...(accepted?{evidence_source:'receipt_ocr',payment_accepted_at:new Date().toISOString()}:{} )}).eq('id',order.id).select().single();
 if(u.error?.code==='23505')return json({error:'This transaction reference has already been submitted. Contact VIAE for review.'},409);check(u.error);order=u.data;
 if(accepted){const q=await admin.from('viae_email_jobs').upsert({business_id:BUSINESS,kind:'customer_order',reference_id:order.id},{onConflict:'kind,reference_id',ignoreDuplicates:true});check(q.error);}

 }
 if(body.action==='delivery'){
 const licensedItems=order.items.filter((i:any)=>i.purchaseKind==='generator_licence');
 if(!order.payment_accepted_at||!['paid','receipt_accepted','delivered'].includes(order.status))return json({error:'Payment has not been accepted'},409);
 if(!order.delivery){const delivery=await createDelivery(admin,order);
 const u=await admin.from('viae_web_orders').update({delivery}).eq('id',order.id).select().single();check(u.error);order=u.data;}
 if(!order.email_id){const termsFile=order.checkout_consent?.termsVersion==='2026-12-04-v1.1'?'VIAE-Purchase-Terms-v1.1.md':'VIAE-Purchase-Terms-v1.md';const terms=await fetch('https://viaeph.com/viae-studio/'+termsFile);if(!terms.ok)throw new Error('Purchase terms unavailable');const attachments:any[]=[{filename:termsFile,content:base64(new Uint8Array(await terms.arrayBuffer()))}];
 const mail=await sendViaeGmail(admin,{to:[order.email],subject:(order.test_mode?'[TEST] ':'')+'Your VIAE files / '+order.id.slice(0,8).toUpperCase(),title:order.delivery.length?'Your files are ready.':'Your order is confirmed.',text:['Hello '+order.name+',','Thank you for your purchase.','ITEMS PURCHASED',...order.items.flatMap((i:any)=>[i.title+' / Digital File / Quantity '+i.quantity,...(i.bundleComponents||[]).map((c:any)=>'  Included: '+c.title)]),'TOTAL AMOUNT PAID: '+order.currency+' '+Number(order.amount).toFixed(2),...(order.promo_code?['Promo code: '+order.promo_code]:[]),...(licensedItems.length?['YOUR GENERATOR ACCESS',...licensedItems.map((i:any)=>i.title+'\nhttps://viaeph.com/generator/3d-prints-maker?product='+encodeURIComponent(i.generatorFamily||'names')),'Sign in or create your free VIAE member account using this email address. Your verified purchase unlocks the matching generator. Each generator is sold and licensed separately.']:[]),...(order.delivery.length?['YOUR FILES\nEach link opens a VIAE download page. No Google account is needed. Each link works once, within '+LINK_DAYS+' days, so open it on the device where you want to save the file. If a download fails, reply to this email and we will send a new link.']:[]),...order.delivery.map((f:any)=>f.name+'\n'+f.url),order.checkout_consent?.commercialLicenseIncluded?'Commercial License included in your purchase. Your license and purchase terms are attached.':'Your purchase terms are attached.','Share a photo or video of your purchased item with us on Facebook to receive a promo code for your next purchase. Message VIAE and include your order reference.','https://www.facebook.com/viae.ph/'].join('\n\n'),attachments});const u=await admin.from('viae_web_orders').update({email_id:mail.id,email_error:null,status:'delivered'}).eq('id',order.id).select().single();check(u.error);order=u.data;
 }
 // Retry the merchant notice independently if the customer's email was already sent.
 const original=await admin.from('viae_form_submissions').select('details').eq('id',order.id).single();check(original.error);
 const updatedNotice=await admin.from('viae_form_submissions').update({subject:(order.test_mode?'[TEST] ':'')+'Paid website order / '+order.id.slice(0,8),details:{...original.data.details,source:'paid_website_order',webOrderId:order.id,paymentMethod:order.method,currency:order.currency,total:order.amount,emailDelivery:'Sent',testMode:order.test_mode,bankConfirmed:order.bank_confirmed}}).eq('id',order.id);check(updatedNotice.error);
 // A separate merchant receipt is queued durably through the enquiry notifier.
 const noticeHash=await hash('viae-paid-merchant:'+order.id);
 const noticeId=[noticeHash.slice(0,8),noticeHash.slice(8,12),noticeHash.slice(12,16),noticeHash.slice(16,20),noticeHash.slice(20,32)].join('-');
 const notice=await admin.from('viae_form_submissions').upsert({id:noticeId,business_id:BUSINESS,form_type:'print_service',name:order.name,email:order.email,subject:(order.test_mode?'[TEST] ':'')+'Payment received / '+order.id.slice(0,8),message:order.currency+' '+order.amount+' / '+order.method+'\n'+order.items.map((i:any)=>i.title+'  x  '+i.quantity).join('\n'),details:{source:'paid_website_order',webOrderId:order.id,testMode:order.test_mode,bankConfirmed:order.bank_confirmed}},{onConflict:'id',ignoreDuplicates:true});check(notice.error);
 }
 if(!['status','capture','delivery','proof','recover'].includes(body.action))return json({error:'Unknown action'},400);
 return json({orderId:order.id,status:order.status,method:order.method,amount:order.amount,currency:order.currency,email:order.email,emailAccepted:!!order.email_id,promoCode:order.promo_code,discount:Math.max(Number(order.promo_discount||0),Number(order.quantity_discount||0)),subtotal:order.subtotal,paid:!!order.payment_accepted_at,bankConfirmed:order.bank_confirmed,files:order.payment_accepted_at?(order.delivery||[]).map(({key,...f}:any)=>f):[]});
 }catch(e){console.error('VIAE checkout failed',e instanceof Error?e.message:'unknown');return json({error:e instanceof Error?e.message:'Checkout unavailable'},500);}
});

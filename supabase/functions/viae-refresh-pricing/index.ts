import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.49.4";
Deno.serve(async req=>{
 if(req.method!=='POST')return Response.json({error:'Method not allowed'},{status:405});
 const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 const key=await admin.rpc('viae_email_worker_key');
 if(!key.data||req.headers.get('x-viae-worker')!==key.data)return Response.json({error:'Server access required'},{status:403});
 try{
  const source='https://api.frankfurter.dev/v1/latest?base=USD&symbols=PHP';
  const response=await fetch(source,{signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Exchange rate provider unavailable');
  const rate=await response.json(),php=Number(rate.rates?.PHP);
  if(rate.base!=='USD'||!/^\d{4}-\d{2}-\d{2}$/.test(rate.date)||!Number.isFinite(php)||php<20||php>150)throw Error('Invalid exchange rate');
  const business='3fe4c82d-a659-406b-b290-32d8a49f2bdf';
  const settings=await admin.from('viae_commerce_settings').select('international_pricing').eq('business_id',business).single();if(settings.error)throw settings.error;
  const updated=await admin.from('viae_commerce_settings').update({international_pricing:{...settings.data.international_pricing,php_per_usd:php,rate_date:rate.date,rate_source:source,rate_refreshed_at:new Date().toISOString()}}).eq('business_id',business);if(updated.error)throw updated.error;
  return Response.json({updated:true,phpPerUsd:php,rateDate:rate.date});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Rate refresh failed; previous rate retained'},{status:502});}
});

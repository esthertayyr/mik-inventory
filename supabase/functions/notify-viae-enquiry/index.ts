import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

import {sendViaeGmail} from '../_shared/viae-email.ts';
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, "Content-Type": "application/json" },
});

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let id = "";
  try {
    const body = await request.json();
    id = typeof body?.submissionId === "string" ? body.submissionId : "";
    if (!/^[0-9a-fA-F-]{36}$/.test(id)) return json({ error: "Invalid enquiry" }, 400);

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Email service is not configured" }, 503);
    const admin = createClient(url, serviceKey);
    const { data: claim, error: claimError } = await admin
      .from("viae_form_submissions")
      .update({ email_notification_claimed_at: new Date().toISOString() })
      .eq("id", id)
      .eq("business_id", "3fe4c82d-a659-406b-b290-32d8a49f2bdf")
      .is("email_notification_claimed_at", null)
      .select("id")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claim) return json({ sent: false, duplicate: true });

    const { data: enquiry, error: enquiryError } = await admin
      .from("viae_form_submissions")
      .select("id,form_type,name,email,subject,message,details,created_at,email_notification_parts")
      .eq("id", id)
      .eq("business_id", "3fe4c82d-a659-406b-b290-32d8a49f2bdf")
      .single();
    if (enquiryError || !enquiry) throw enquiryError ?? new Error("Enquiry not found");

    const details = enquiry.details && typeof enquiry.details === "object" ? enquiry.details as Record<string, unknown> : {};
    const attachmentList = Array.isArray(details.attachments) ? details.attachments as Array<{name?:string;storage_path?:string;content_type?:string}> : [];
    const attachmentNames = attachmentList.map(item => `• ${String(item.name || "Reference image").slice(0, 160)}`).join("\n");
    const lines = [
      "A new enquiry was submitted on the VIAE website.",
      "",
      `Type: ${enquiry.subject || enquiry.form_type}`,
      `Name: ${enquiry.name}`,
      `Email: ${enquiry.email}`,
      `Received: ${enquiry.created_at}`,
      "",
      String(enquiry.message || "").slice(0, 8000),
      attachmentList.length ? `\nReference images saved in MIK:\n${attachmentNames}` : "",
      "",
      "Open MIK → VIAE → Website enquiries to review the full enquiry and its private image attachments.",
    ].filter(Boolean).join("\n");
    const batches:Array<Array<{filename:string;content:string;contentType:string}>>=[[]];let batchBytes=0;
    if(attachmentList.length>12)throw new Error('This submission exceeds the supported image count. Review images in MIK.');
    for(const image of attachmentList){
      const path=String(image.storage_path||'');
      if(!path.startsWith('3fe4c82d-a659-406b-b290-32d8a49f2bdf/'+enquiry.id+'/')||path.includes('..')||!/^3fe4c82d-a659-406b-b290-32d8a49f2bdf\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(path))throw new Error('An uploaded image has an invalid private path.');
      const file=await admin.storage.from('viae-enquiry-attachments').download(path);if(file.error||!file.data)throw new Error('An uploaded image could not be loaded for email.');
      if(file.data.size>5*1024*1024)throw new Error('An image exceeds the supported 5 MB limit.');
      if(batchBytes+file.data.size>12*1024*1024&&batches[batches.length-1].length){batches.push([]);batchBytes=0;}
      const bytes=new Uint8Array(await file.data.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      const extension=path.split('.').pop();batches[batches.length-1].push({filename:image.name||'Customer-image.'+extension,content:btoa(binary),contentType:extension==='jpg'?'image/jpeg':'image/'+extension});batchBytes+=file.data.size;
    }
    const proof=details.source==='maya_payment_proof';
    const manifest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(attachmentList.map(i=>i.storage_path)))))).map(x=>x.toString(16).padStart(2,'0')).join('');
    const sentParts={...(enquiry.email_notification_parts||{})};
    for(let index=0;index<batches.length;index++){
      const part=manifest+'-'+index;if(sentParts[part])continue;
      const title=proof?'Payment proof received':'New website enquiry';
      const suffix=batches.length>1?' / Images '+(index+1)+' of '+batches.length:'';
      const result=await sendViaeGmail(admin,{to:['viaeph@gmail.com'],replyTo:enquiry.email,title,subject:'[VIAE] '+(proof?'Maya payment proof':'New enquiry')+' from '+String(enquiry.name).slice(0,100)+suffix,text:lines+'\n\n'+(attachmentList.length?'Uploaded images are attached to this email.':'')+(proof?'\nReceipt screenshots are payment evidence; see MIK for payment confirmation status.':''),attachments:batches[index],action:{label:'Open MIK',url:'https://mik-inventory.vercel.app/'}});
      sentParts[part]=result.id;
      const saved=await admin.from('viae_form_submissions').update({email_notification_parts:sentParts}).eq('id',id);if(saved.error)throw saved.error;
    }
    return json({ sent: true });
  } catch (error) {
    if (id) {
      const url = Deno.env.get("SUPABASE_URL");
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (url && serviceKey) {
        const admin = createClient(url, serviceKey);
        await admin.from("viae_form_submissions").update({ email_notification_claimed_at: null }).eq("id", id).eq("business_id", "3fe4c82d-a659-406b-b290-32d8a49f2bdf");
      }
    }
    console.error("VIAE enquiry email failed", error);
    return json({ error: error instanceof Error ? error.message : "Email could not be sent" }, 500);
  }
});

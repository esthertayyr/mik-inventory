import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const BUSINESS = "3fe4c82d-a659-406b-b290-32d8a49f2bdf";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
function error(message: string, status = 400) { return new Response(JSON.stringify({ error: message }), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } }); }

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return error("Method not allowed", 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const supplied = new URL(req.url).searchParams.get("token") || "";
    if (!/^[a-f0-9]{64}$/.test(supplied)) return error("Invalid download link.",403);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(supplied)))).map(x=>x.toString(16).padStart(2,"0")).join("");
    const {data: grants,error: grantError}=await admin.rpc("claim_viae_customer_download",{p_hash:hash});
    const grant=grants?.[0];
    if(grantError||!grant) return error("This download link has expired or reached its download limit.",403);
    const key=String(grant.relative_path);
    if(key.includes("..")||key.startsWith("/"))return error("Invalid private file.",403);
    const signed=await admin.storage.from("viae-catalogue-files").createSignedUrl(key,60);
    if(signed.error||!signed.data?.signedUrl)return error("This private file is temporarily unavailable. Contact VIAE.",503);
    const result=await fetch(signed.data.signedUrl);
    if(!result.ok||!result.body)return error("Private file could not be returned.",503);
    const safeName = String(grant.file_name).replace(/[\r\n"\\]/g, "_");
    const headers = new Headers(cors);
    headers.set("Content-Type", "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename="${safeName}"`);
    headers.set("Cache-Control", "private, no-store");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Content-Type-Options", "nosniff");
    if (result.headers.get("content-length")) headers.set("Content-Length", result.headers.get("content-length")!);
    return new Response(result.body, { headers });
  } catch (errorValue) {
    console.error("VIAE customer download failed");
    return error("VIAE file download failed. Please contact VIAE.", 500);
  }
});

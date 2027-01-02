import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { driveToken, openDriveFile } from '../_shared/viae-drive.ts';
import { BUCKET } from '../_shared/viae-delivery.ts';

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const error = (message: string, status = 400) => reply({ error: message }, status);
const EXPIRED = "This download link has expired, was replaced or reached its download limit. Contact VIAE for a new link.";

// Opened straight from an email, a problem shows on the VIAE page instead of as raw text.
const problem = (req: Request, reason: "ended" | "unavailable") => (req.headers.get("accept") || "").includes("text/html")
  ? new Response(null, { status: 303, headers: { ...cors, Location: `https://viaeph.com/download#${reason}`, "Cache-Control": "no-store" } })
  : reason === "ended" ? error(EXPIRED, 403) : error("This file is temporarily unavailable. Your download was not counted. Try again shortly or contact VIAE.", 503);

async function openFile(admin: any, grant: any): Promise<Response | null> {
  if (grant.drive_file_id) {
    try {
      const file = await openDriveFile(await driveToken(admin), grant.drive_file_id);
      if (file.ok && file.body) return file;
      await file.body?.cancel();
    } catch { /* use the stored copy while the Drive move is being verified */ }
  }
  const key = String(grant.relative_path || "");
  if (!key || key.startsWith("drive/")) return null;
  if (key.includes("..") || key.startsWith("/")) return null;
  const signed = await admin.storage.from(BUCKET).createSignedUrl(key, 60);
  if (signed.error || !signed.data?.signedUrl) return null;
  const file = await fetch(signed.data.signedUrl);
  return file.ok && file.body ? file : null;
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return error("Method not allowed", 405);
  let file: Response | null = null;
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const params = new URL(req.url).searchParams, supplied = params.get("token") || "";
    if (!/^[a-f0-9]{64}$/.test(supplied)) return error("Invalid download link.", 403);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(supplied)))).map(x => x.toString(16).padStart(2, "0")).join("");
    const found = await admin.from("viae_customer_downloads").select("relative_path,drive_file_id,file_name,expires_at,revoked_at,download_limit").eq("token_hash", hash).maybeSingle();
    if (found.error) return error("The download service is unavailable. Try again shortly.", 503);
    const grant = found.data;
    if (!grant || grant.revoked_at || new Date(grant.expires_at).getTime() <= Date.now()) return problem(req, "ended");
    // The download page shows these details without using up a download.
    if (params.get("info") === "1") return reply({ name: grant.file_name, expiresAt: grant.expires_at, limit: grant.download_limit });
    // Open the file before counting the download, so an outage never costs the customer one.
    file = await openFile(admin, grant);
    if (!file) return problem(req, "unavailable");
    const claimed = await admin.rpc("claim_viae_customer_download", { p_hash: hash });
    if (claimed.error || !claimed.data?.[0]) { await file.body?.cancel(); return problem(req, "ended"); }
    const name = String(grant.file_name).replace(/[\r\n"\\]/g, "_");
    const headers = new Headers(cors);
    headers.set("Content-Type", "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    headers.set("Cache-Control", "private, no-store");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Content-Type-Options", "nosniff");
    const length = file.headers.get("content-length");
    if (length && !file.headers.get("content-encoding")) headers.set("Content-Length", length);
    return new Response(file.body, { headers });
  } catch {
    await file?.body?.cancel().catch(() => {});
    console.error("VIAE customer download failed");
    return error("VIAE file download failed. Please contact VIAE.", 500);
  }
});

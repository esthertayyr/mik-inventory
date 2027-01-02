import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { driveToken, openDriveFile } from '../_shared/viae-drive.ts';

const BUSINESS = "3fe4c82d-a659-406b-b290-32d8a49f2bdf";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
function error(message: string, status = 400) { return new Response(JSON.stringify({ error: message }), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } }); }

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return error("Method not allowed", 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: auth, error: authError } = await admin.auth.getUser(bearer);
    if (authError || !auth.user) return error("Sign in to MIK first.", 401);
    const { data: member } = await admin.from("business_memberships").select("user_id").eq("business_id", BUSINESS).eq("user_id", auth.user.id).maybeSingle();
    const { data: staff } = await admin.from("shop_staff_accounts").select("active").eq("business_id", BUSINESS).eq("user_id", auth.user.id).maybeSingle();
    if (!member && !staff?.active) return error("VIAE team access is required.", 403);
    const { fileId } = await req.json();
    if (typeof fileId !== "string" || !/^[A-Za-z0-9_-]{10,200}$/.test(fileId)) return error("Invalid Google Drive file.");
    // Only files registered in the VIAE library can be opened with the shop's Drive connection.
    const { data: file } = await admin.from("viae_drive_files").select("drive_file_id,file_name,mime_type").eq("business_id", BUSINESS).eq("drive_file_id", fileId).limit(1).maybeSingle();
    if (!file) return error("This file is not registered in the MIK Drive library.", 404);
    const result = await openDriveFile(await driveToken(admin), file.drive_file_id);
    if (!result.ok || !result.body) return error("Google Drive could not return this file.", result.status || 502);
    const safeName = String(file.file_name).replace(/[\r\n"\\]/g, "_");
    const headers = new Headers(cors);
    headers.set("Content-Type", file.mime_type || "application/octet-stream");
    headers.set("Content-Disposition", `attachment; filename="${safeName}"`);
    headers.set("Cache-Control", "private, no-store");
    if (result.headers.get("content-length")) headers.set("Content-Length", result.headers.get("content-length")!);
    return new Response(result.body, { headers });
  } catch (errorValue) {
    console.error("VIAE Drive download failed", errorValue);
    return error(errorValue instanceof Error ? errorValue.message : "VIAE file download failed.", 500);
  }
});

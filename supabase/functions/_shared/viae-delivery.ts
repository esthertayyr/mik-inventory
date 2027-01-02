import { driveFileProblem, driveProblemText, driveToken, uniqueFiles, VIAE_BUSINESS_ID, withDriveIds, workingFileKey, type WorkingFile } from './viae-drive.ts';
import { resolveCatalogueBundle } from './viae-bundle-files.ts';

export const LINK_DAYS = 7;
// One use, so a shared link stops working once the file is downloaded. Staff can press Resend files in MIK.
export const LINK_DOWNLOADS = 1;
export const BUCKET = 'viae-catalogue-files';
const DOWNLOAD_PAGE = 'https://viaeph.com/download';
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer)).map(x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (value: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));

// The same order, revision and file always give the same token, so a retried delivery reuses its links.
async function linkToken(order: any, key: string) {
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', secret, new TextEncoder().encode(`viae-delivery:${order.id}:${order.delivery_revision || 0}:${key}`)));
}

// Orders placed before the Drive move have no Drive IDs. Use the product's catalogue record ID, and accept
// its current Drive file only when the checksum proves that it is the file the customer bought.
async function purchasedFiles(admin: any, order: any): Promise<WorkingFile[]> {
  const all: WorkingFile[] = [];
  for (const item of order.items) {
    if (item.format && item.format !== 'digital') continue;
    let files = await withDriveIds(admin, item.files || []);
    // A licence-only generator is activated on the member account and has no file to send.
    if (!files.length && item.fulfilment === 'member_licence_activation') continue;
    if (!files.length) throw new Error(`${item.title || item.code} has no files to deliver. Link its file in MIK.`);
    if (item.id && files.some(file => !file.drive_file_id && file.sha256)) {
      const product = await admin.from('viae_design_catalogue').select('*').eq('business_id', VIAE_BUSINESS_ID).eq('id', item.id).maybeSingle();
      const current = product.data ? await resolveCatalogueBundle(admin, product.data).catch(() => ({ files: [] })) : { files: [] };
      files = files.map(file => file.drive_file_id ? file : { ...file, drive_file_id: (current.files as WorkingFile[]).find(now => now.sha256 && now.sha256 === file.sha256)?.drive_file_id });
    }
    all.push(...files);
  }
  return uniqueFiles(all);
}

async function storedCopyExists(admin: any, file: WorkingFile) {
  if (!file.storage_key) return false;
  const signed = await admin.storage.from(BUCKET).createSignedUrl(file.storage_key, 60);
  return !signed.error && !!signed.data?.signedUrl;
}

// Every link is checked before the email goes out. The stored copy is a fallback until the Drive move is verified.
export async function createDelivery(admin: any, order: any) {
  const files = await purchasedFiles(admin, order);
  if (files.some(file => !workingFileKey(file))) throw new Error('A purchased file is not linked. Check the product files in MIK.');
  const token = files.some(file => file.drive_file_id) ? await driveToken(admin).catch(() => '') : '';
  const checked = await Promise.all(files.map(async file => {
    const problem = token ? await driveFileProblem(token, file) : file.drive_file_id ? 'drive_error' : 'missing_id';
    if (!problem) return file;
    if (await storedCopyExists(admin, file)) return file;
    throw new Error(`${String(file.file || file.label).split(/[\\/]/).pop()}: ${driveProblemText[problem]}`);
  }));
  const delivery = [];
  for (const file of checked) {
    const key = workingFileKey(file), raw = await linkToken(order, key), name = String(file.file || file.label || 'VIAE file').split(/[\\/]/).pop()!;
    const token_hash = await sha256(raw);
    const existing = await admin.from('viae_customer_downloads').select('token_hash').eq('token_hash', token_hash).maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    if (!existing.data) {
      const grant = await admin.from('viae_customer_downloads').insert({ business_id: VIAE_BUSINESS_ID, ...(order.sandbox ? {} : { web_order_id: order.id }), token_hash, relative_path: file.storage_key || `drive/${file.drive_file_id}`, drive_file_id: file.drive_file_id || null, file_name: name, test_mode: !!(order.sandbox || order.test_mode), payment_verified: true, expires_at: new Date(Date.now() + LINK_DAYS * 86400000).toISOString(), download_limit: LINK_DOWNLOADS });
      if (grant.error) throw new Error(grant.error.message);
    }
    delivery.push({ name, key, product: file.product_title, bytes: file.bytes, url: `${DOWNLOAD_PAGE}#${raw}` });
  }
  return delivery;
}

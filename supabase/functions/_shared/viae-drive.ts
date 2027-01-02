// Server-side access to the VIAE Google Drive library. Files stay private: nothing here changes Drive sharing.
export const VIAE_BUSINESS_ID = '3fe4c82d-a659-406b-b290-32d8a49f2bdf';
export type WorkingFile = { file?: string; label?: string; bytes?: number; sha256?: string; storage_key?: string; drive_file_id?: string; catalogue_id?: string; catalogue_code?: string; product_title?: string };
export type DriveProblem = 'missing_id' | 'not_found' | 'trashed' | 'size_mismatch' | 'path_mismatch' | 'drive_error';
export const driveProblemText: Record<DriveProblem, string> = {
  missing_id: 'This file has no Google Drive link yet. Sync it from MIK to add one.',
  not_found: 'MIK cannot open this file in Google Drive. It may have been deleted or added by hand. Sync it again from MIK.',
  trashed: 'This file is in the Google Drive trash. Restore it in Drive, then check again.',
  size_mismatch: 'The file in Google Drive differs from the catalogue master. Sync it again from MIK.',
  path_mismatch: 'This Drive file is registered under a different catalogue file. Review the link before using it.',
  drive_error: 'Google Drive did not respond. Try again, or reconnect Google Drive in MIK.',
};

const decode = (value: string) => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
async function unseal(value: string, raw: string) {
  const [iv, cipher] = value.split('.');
  const key = await crypto.subtle.importKey('raw', decode(raw), 'AES-GCM', false, ['decrypt']);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, key, decode(cipher)));
}

export async function driveToken(admin: any): Promise<string> {
  const connection = await admin.from('viae_drive_connections').select('encrypted_refresh_token').eq('business_id', VIAE_BUSINESS_ID).maybeSingle();
  if (connection.error || !connection.data) throw new Error('Google Drive is not connected. Connect it in MIK.');
  const key = await admin.rpc('viae_google_drive_encryption_key');
  if (key.error || !key.data) throw new Error('Private token storage is not ready. Contact MIK support.');
  const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: Deno.env.get('GOOGLE_CLIENT_ID')!, client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET')!, refresh_token: await unseal(connection.data.encrypted_refresh_token, key.data), grant_type: 'refresh_token' }) });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error('Google Drive needs reconnecting. Ask the VIAE owner to reconnect it in MIK.');
  return result.access_token;
}

export async function driveFileProblem(token: string, file: WorkingFile, checkSize = false): Promise<DriveProblem | null> {
  if (!file.drive_file_id) return 'missing_id';
  try {
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.drive_file_id)}?fields=id,size,trashed`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return 'not_found';
    if (!response.ok) return 'drive_error';
    const info = await response.json();
    if (info.trashed) return 'trashed';
    return checkSize && file.bytes && Number(info.size) !== Number(file.bytes) ? 'size_mismatch' : null;
  } catch { return 'drive_error'; }
}

export function openDriveFile(token: string, id: string) {
  return fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
}

// Drive IDs are the identity of a file. Storage paths and codes changed when the catalogue was renumbered,
// so a file without an ID is matched only by its exact registered catalogue path.
export async function withDriveIds(admin: any, files: WorkingFile[]): Promise<WorkingFile[]> {
  const paths = files.filter(file => !file.drive_file_id && file.file).map(file => file.file!);
  if (!paths.length) return files;
  const found = await admin.from('viae_drive_files').select('relative_path,drive_file_id').eq('business_id', VIAE_BUSINESS_ID).in('relative_path', paths);
  if (found.error) throw new Error(found.error.message);
  const ids = new Map<string, string>(found.data.map((row: any) => [row.relative_path, row.drive_file_id]));
  return files.map(file => file.drive_file_id || !ids.has(file.file!) ? file : { ...file, drive_file_id: ids.get(file.file!) });
}

export const workingFileKey = (file: WorkingFile) => file.drive_file_id || file.storage_key || '';
export function uniqueFiles(files: WorkingFile[]) {
  return [...new Map(files.map(file => [workingFileKey(file), file])).values()];
}

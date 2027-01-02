import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { supabase } from './supabase';

type CatalogueFolder = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
};
type CatalogueEntry = { serial: string; main?: string; preview?: string };

async function customerManifestFile(folder: CatalogueFolder): Promise<File> {
  try {
    const publicFolder = await folder.getDirectoryHandle('Public_Catalogue');
    return await (await publicFolder.getFileHandle('Catalogue_Data.json')).getFile();
  } catch (error) {
    if ((error as DOMException).name !== 'NotFoundError') throw error;
    return await (await folder.getFileHandle('Catalogue_Data.json')).getFile();
  }
}

async function folderSetting(value?: CatalogueFolder) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mik-viae-catalogue', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('settings');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<CatalogueFolder | undefined>((resolve, reject) => {
      const transaction = database.transaction('settings', value ? 'readwrite' : 'readonly');
      const settings = transaction.objectStore('settings');
      const request = value ? settings.put(value, 'folder') : settings.get('folder');
      transaction.oncomplete = () => resolve(value ?? request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export function useViaeCatalogueFiles(canEdit: boolean, onSync: () => Promise<void>, showMessage: (message: string) => void) {
  const picker = Platform.OS === 'web'
    ? (window as Window & { showDirectoryPicker?: () => Promise<CatalogueFolder> }).showDirectoryPicker
    : undefined;
  const [folder, setFolder] = useState<CatalogueFolder>();
  const [connected, setConnected] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const manifest = useRef('');
  const running = useRef(false);

  useEffect(() => {
    if (!canEdit || !picker) return;
    let active = true;
    void folderSetting().then(async saved => {
      if (!saved) return;
      const allowed = await saved.queryPermission({ mode: 'read' }) === 'granted';
      if (!active) return;
      setFolder(saved);
      setConnected(allowed);
    }).catch(() => {});
    return () => { active = false; };
  }, [canEdit, picker]);

  async function connect() {
    if (!picker) return;
    setUploadProgress('Opening folder selection…');
    try {
      // Open the picker immediately during the click gesture. A stale saved
      // handle can be denied silently, and awaiting permission first can also
      // consume the browser gesture needed to open the native folder picker.
      const next = await picker.call(window);
      // Selecting a folder in the browser picker grants read access for this
      // handle. Avoid a second permission prompt, which can be dismissed and
      // was being misreported as a canceled folder selection.
      if (await next.queryPermission({ mode: 'read' }) !== 'granted') {
        setUploadProgress('The folder was selected, but browser read access is not active. Select it again and allow access if prompted.');
        return;
      }
      await next.getFileHandle('Catalogue_Data.json');
      manifest.current = '';
      setFolder(next);
      setConnected(true);
      await folderSetting(next);
      setUploadProgress('VIAE source folder connected.');
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        setUploadProgress('Folder selection canceled. Choose the VIAE folder to continue.');
      } else {
        const detail = (error as Error).name === 'NotFoundError'
          ? 'That folder does not contain Catalogue_Data.json.'
          : (error as Error).message;
        setUploadProgress(`Could not connect the source folder. ${detail}`);
        showMessage(`Could not connect the source folder. ${detail}`);
      }
    }
  }

  const sync = useCallback(async () => {
    if (!canEdit || !connected || !folder || running.current) return;
    running.current = true;
    try {
      if (await folder.queryPermission({ mode: 'read' }) !== 'granted') {
        setConnected(false);
        return;
      }
      const file = await customerManifestFile(folder);
      const contents = await file.text();
      const { sets } = JSON.parse(contents);
      if (!Array.isArray(sets) || sets.length === 0) throw new Error('Catalogue_Data.json has no entries.');
      // The desktop and MIK use different codes for these two legacy sets.
      const aliases: Record<string, string> = { C099: 'G002', C101: 'G003' };
      const items = sets.map((entry: CatalogueEntry) => ({ ...entry, serial: aliases[entry.serial] ?? entry.serial }));
      if (manifest.current !== contents) {
        setSyncing(true);
        // The private download-library manifest intentionally contains only
        // serials, names, and download paths. Do not import it as the full
        // catalogue: missing category data would turn hosted generators into
        // "Other" and can violate the published-item database guard.
        const hasFullCatalogueData = items.every((entry: CatalogueEntry) =>
          typeof entry.main === 'string' && entry.main.trim().length > 0 &&
          typeof entry.preview === 'string' && entry.preview.trim().length > 0,
        );
        if (hasFullCatalogueData) {
          const { data, error } = await supabase.rpc('import_viae_design_catalogue', {
            p_items: items,
            p_reconcile_missing: false,
          });
          if (error) throw new Error(error.message);
          await onSync();
          showMessage(`${data} customer catalogue entries synced from the VIAE folder.`);
        } else {
          showMessage('Private file-library manifest detected. Catalogue records were left unchanged; linked files stay in Google Drive.');
        }
        manifest.current = contents;
      }
    } catch (error) {
      showMessage(`Catalogue sync failed. ${(error as Error).message}`);
    } finally {
      running.current = false;
      setSyncing(false);
    }
  }, [canEdit, connected, folder, onSync, showMessage]);

  useEffect(() => {
    if (!connected) return;
    void sync();
    const timer = setInterval(() => { void sync(); }, 60_000);
    window.addEventListener('focus', sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', sync);
    };
  }, [connected, sync]);

  return { supported: Boolean(picker), connected, reconnect: Boolean(folder), syncing, uploadProgress, connect, sync };
}

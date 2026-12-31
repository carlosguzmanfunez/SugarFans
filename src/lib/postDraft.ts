// Device-local composer recovery. Each account and managed profile has its own
// draft. No post bodies, sessions or signed URLs go into the service-worker cache.
import { BRAND } from '../config/brand';
import type { MediaUpload } from './backend/socialTypes';

export interface PostDraft {
  id: string;
  text: string;
  locked: boolean;
  submitted: boolean;
  file?: { uploadId: string; name: string; type: string; size: number; lastModified: number };
  media?: MediaUpload;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const freshPostDraft = (): PostDraft => ({ id: crypto.randomUUID(), text: '', locked: false, submitted: false });
export const postDraftScope = (userId: string, profileId?: string) => `${BRAND.storagePrefix}post-draft:v1:${userId}:${profileId ?? 'own'}`;
export const readPostDraft = (scope: string): PostDraft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(scope) ?? 'null') as PostDraft | null;
    return d && uuid.test(d.id) && typeof d.text === 'string' && typeof d.locked === 'boolean'
      && typeof d.submitted === 'boolean' && (!d.file || uuid.test(d.file.uploadId)) ? d : null;
  } catch { return null; }
};
export const writePostDraft = (scope: string, draft: PostDraft): void => {
  localStorage.setItem(scope, JSON.stringify(draft));
};
const database = () => new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open(`${BRAND.storagePrefix}post-draft-files-v1`, 1);
  req.onupgradeneeded = () => req.result.createObjectStore('files');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
  req.onblocked = () => reject(new Error('Draft storage is busy'));
});
const fileKey = (scope: string, uploadId: string) => `${scope}:${uploadId}`;
const fileTransaction = async <T,>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('files', mode);
    const request = action(tx.objectStore('files'));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Draft storage failed')); };
  });
};
export const savePostDraftFile = async (scope: string, uploadId: string, file: File): Promise<void> => {
  await fileTransaction('readwrite', store => store.put(file, fileKey(scope, uploadId)));
};
export const readPostDraftFile = async (scope: string, draft: PostDraft): Promise<File | null> => {
  if (!draft.file) return null;
  const stored = await fileTransaction('readonly', store => store.get(fileKey(scope, draft.file!.uploadId))) as Blob | undefined;
  return stored ? new File([stored], draft.file.name, { type: draft.file.type, lastModified: draft.file.lastModified }) : null;
};
export const removePostDraftFile = async (scope: string, uploadId: string): Promise<void> => {
  await fileTransaction('readwrite', store => store.delete(fileKey(scope, uploadId)));
};
// Call only after confirmed publication or an explicit discard before submission.
// An uncertain publication keeps both references so a later retry can recover it.
export const clearPostDraft = async (scope: string, draft: PostDraft): Promise<void> => {
  if (readPostDraft(scope)?.id !== draft.id) return;
  localStorage.removeItem(scope);
  if (draft.file) await removePostDraftFile(scope, draft.file.uploadId).catch(() => undefined);
};
export const withPostDraftLock = async <T,>(scope: string, work: () => Promise<T>): Promise<T> => {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(scope, work);
  // The database primary key also protects browsers without Web Locks.
  return work();
};

// Browser-only implementation of likes, comments, uploads and live rooms (dev
// and offline tests). Files go to IndexedDB (too big for localStorage); live
// rooms signal over a BroadcastChannel, so both people must use the same browser.
import { cleanSocials } from '../creatorLinks';
import { avatarOrEmpty } from './shared';
import { readJSON, writeJSONChecked, newId } from '../storage';
import { extensionOf, validateMedia } from '../media';
import { shrinkPostImage } from '../postImage';
import type { AuthResult, User } from './types';
import type { FeedPost, PostComment, PublicCreator, SocialBackend } from './socialTypes';
import { BRAND } from '../../config/brand';
import { DEMO_CREATOR_COUNTRIES, OTHER_COUNTRY } from '../../config/countries';

interface Store {
  likes: Record<string, string[]>; // post id -> user ids
  comments: PostComment[];
  follows?: Record<string, string[]>; // creator profile id -> user ids
}

interface Deps {
  listAccounts(): User[];
  viewer(): Pick<User, 'id' | 'role'> | undefined;
  notify(): void;
}

const KEY = 'social';
// Demo catalogue ids (src/data/mockData.ts); the app lists those itself.
const DEMO_IDS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const toPublicCreator = (a: User): PublicCreator => ({
  id: a.creatorProfileId!,
  name: a.name,
  avatar: avatarOrEmpty(a.avatar),
  bio: a.bio ?? '',
  isVerified: !!a.isVerified,
  subscriptionPrice: a.subscriptionPrice ?? 9.99,
  posts: a.createdPosts.filter((p) => !p.isDraft).length,
  createdAt: a.createdAt,
  category: a.settings.category ?? '',
  cover: a.cover ?? '',
  username: a.username,
});
const ok: AuthResult = { ok: true };
const fail = (error: string): AuthResult => ({ ok: false, error });

// --- IndexedDB file store -------------------------------------------------
const DB_NAME = `${BRAND.storagePrefix}media`;
const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction('files', mode).objectStore('files'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
};
const urls = new Map<string, string>();
export const fileUrl = async (path: string) => {
  if (urls.has(path)) return urls.get(path);
  const blob = await tx<Blob | undefined>('readonly', (s) => s.get(path) as IDBRequest<Blob | undefined>).catch(() => undefined);
  if (!blob) return undefined;
  const url = URL.createObjectURL(blob);
  urls.set(path, url);
  return url;
};

export const createLocalSocial = (deps: Deps): SocialBackend => {
  const load = (): Store => ({ likes: {}, comments: [], ...readJSON<Partial<Store>>(KEY, {}) });
  const commit = (fn: (s: Store) => Store): AuthResult => {
    if (!writeJSONChecked(KEY, fn(load()))) return fail('No se pudo guardar: el almacenamiento del navegador está lleno');
    deps.notify();
    return ok;
  };

  return {
    async postsByCreator(creatorProfileId) {
      // A post belongs to its author's profile, or to the managed profile an admin posted as.
      // Drafts only reach their author and admins.
      const viewer = deps.viewer();
      const posts: FeedPost[] = await Promise.all(
        deps.listAccounts().flatMap((a) =>
          a.createdPosts
            .filter((p) => (p.creatorProfileId ?? a.creatorProfileId) === creatorProfileId)
            .filter((p) => !p.isDraft || viewer?.id === a.id || viewer?.role === 'admin')
            .map(async (p) => ({
            id: p.id,
            creatorProfileId,
            authorId: a.id,
            content: p.content,
            isLocked: p.isLocked,
            createdAt: p.createdAt,
            mediaType: p.mediaType,
            mediaPath: p.mediaPath,
            mediaUrl: p.mediaPath ? await fileUrl(p.mediaPath) : undefined,
            ...(p.isDraft ? { isDraft: true } : {}),
          }))
        )
      );
      return posts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async recentPosts(sinceIso) {
      const out: Record<string, { count: number; last: string }> = {};
      for (const a of deps.listAccounts()) {
        for (const p of a.createdPosts) {
          if (p.isDraft || p.createdAt < sinceIso) continue;
          const id = p.creatorProfileId ?? a.creatorProfileId;
          if (!id) continue;
          const cur = out[id];
          out[id] = { count: (cur?.count ?? 0) + 1, last: cur && cur.last > p.createdAt ? cur.last : p.createdAt };
        }
      }
      return out;
    },

    async engagement(postIds, viewer) {
      const s = load();
      return Object.fromEntries(
        postIds.map((id) => [
          id,
          {
            likes: s.likes[id]?.length ?? 0,
            comments: s.comments.filter((c) => c.postId === id).length,
            likedByMe: !!viewer && !!s.likes[id]?.includes(viewer.id),
          },
        ])
      );
    },

    async setLike(user, postId, liked) {
      return commit((s) => {
        const others = (s.likes[postId] ?? []).filter((id) => id !== user.id);
        return { ...s, likes: { ...s.likes, [postId]: liked ? [...others, user.id] : others } };
      });
    },

    async comments(postId) {
      return load().comments.filter((c) => c.postId === postId);
    },

    async addComment(user, postId, creatorProfileId, body) {
      const text = body.trim();
      if (!text) return fail('Escribe un comentario');
      if (text.length > 500) return fail('El comentario no puede superar 500 caracteres');
      return commit((s) => ({
        ...s,
        comments: [
          ...s.comments,
          {
            id: newId(),
            postId,
            creatorProfileId,
            userId: user.id,
            userName: user.name,
            userAvatar: user.avatar,
            body: text,
            createdAt: new Date().toISOString(),
          },
        ],
      }));
    },

    async deleteComment(user, commentId) {
      const c = load().comments.find((x) => x.id === commentId);
      if (!c) return fail('Comentario no encontrado');
      const allowed = c.userId === user.id || user.role === 'admin' || (!!user.creatorProfileId && c.creatorProfileId === user.creatorProfileId);
      if (!allowed) return fail('Esta acción no está permitida');
      return commit((s) => ({ ...s, comments: s.comments.filter((x) => x.id !== commentId) }));
    },

    async uploadMedia(user, original, _kind, uploadId) {
      const check = validateMedia(original);
      if (!check.type) return fail(check.error!);
      // Photos go up already shrunk (see postImage.ts); videos as they are.
      const file = check.type === 'image' && !uploadId ? await shrinkPostImage(original) : original;
      if (user.role !== 'creator' && user.role !== 'admin') return fail('Solo los creadores pueden subir contenido');
      const path = `${user.id}/${uploadId ?? newId()}.${extensionOf(file)}`;
      try {
        if (uploadId) {
          const existing = await tx<Blob | undefined>('readonly', s => s.get(path));
          if (existing) {
            const [a, b] = await Promise.all([existing.arrayBuffer(), file.arrayBuffer()]);
            const left = new Uint8Array(a), right = new Uint8Array(b);
            return left.length === right.length && left.every((v, i) => v === right[i])
              ? { ok: true, media: { path, type: check.type } } : fail('Este archivo ya se guardó con otro contenido.');
          }
        }
        await tx('readwrite', (s) => s.put(file, path));
      } catch {
        return fail('No se pudo guardar el archivo en este navegador');
      }
      return { ok: true, media: { path, type: check.type } };
    },

    async removeMedia(_user, path) {
      await tx('readwrite', (s) => s.delete(path)).catch(() => undefined);
      const url = urls.get(path);
      if (url) URL.revokeObjectURL(url);
      urls.delete(path);
    },

    async publicCreator(creatorProfileId) {
      const a = deps.listAccounts().find((x) => x.role === 'creator' && x.creatorProfileId === creatorProfileId);
      return a ? toPublicCreator(a) : null;
    },

    async creatorLinks(creatorProfileId) {
      const a = deps.listAccounts().find((x) => x.role === 'creator' && x.creatorProfileId === creatorProfileId);
      return { username: a?.username, socials: cleanSocials(a?.settings.socials) };
    },

    async publicCreators() {
      return deps
        .listAccounts()
        .filter((a) => a.role === 'creator' && a.creatorProfileId && !DEMO_IDS.includes(a.creatorProfileId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(toPublicCreator);
    },

    async creatorCountries() {
      const owned = deps
        .listAccounts()
        .filter((a) => a.role === 'creator' && a.creatorProfileId && a.country && a.country !== OTHER_COUNTRY)
        .map((a) => [a.creatorProfileId!, a.country!] as const);
      return { ...DEMO_CREATOR_COUNTRIES, ...Object.fromEntries(owned) };
    },

    // Local mode keeps no dispute evidence.
    async logSubscriberAccess() {},

    async followState(creatorProfileId, viewer) {
      const ids = load().follows?.[creatorProfileId] ?? [];
      return { following: !!viewer && ids.includes(viewer.id), count: ids.length };
    },

    async setFollow(user, creatorProfileId, follow) {
      if (user.creatorProfileId === creatorProfileId) return fail('No puedes seguir tu propio perfil');
      return commit((st) => {
        const ids = (st.follows?.[creatorProfileId] ?? []).filter((id) => id !== user.id);
        return { ...st, follows: { ...st.follows, [creatorProfileId]: follow ? [...ids, user.id] : ids } };
      });
    },
  };
};

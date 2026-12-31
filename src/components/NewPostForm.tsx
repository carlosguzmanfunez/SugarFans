import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { socialApi, type MediaType } from '../lib/social';
import { platformChanged } from '../lib/platform';
import { VIDEO_TYPES, MAX_IMAGE_MB, MAX_VIDEO_MB, validateMedia } from '../lib/media';
import { clearPostDraft, freshPostDraft, postDraftScope, readPostDraft, readPostDraftFile, removePostDraftFile, savePostDraftFile, withPostDraftLock, writePostDraft, type PostDraft } from '../lib/postDraft';
import { REJECTED_MESSAGE } from '../lib/backend/supabaseModeration';
import { checkProfileImage, looksLikePhoto, PHOTO_ACCEPT } from '../lib/profileImage';
import { shrinkPostImage } from '../lib/postImage';
import { useLanguage } from '../context/LanguageContext';

interface Props {
  verified: boolean;
  asProfileId?: string; // admins publishing as a platform-run profile
  // inReview: its photo or video waits for moderation before anyone else sees it.
  onPublished: (inReview?: boolean) => void;
  onCancel?: () => void;
}

// Composer: text + one photo or video, public or subscribers-only. The file is
// uploaded first (Supabase Storage, or IndexedDB offline), then the post is saved.
const PostComposer: React.FC<Props> = ({ verified, asProfileId, onPublished, onCancel }) => {
  const { user, addPost } = useAuth();
  const { t } = useLanguage();
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false);
  const scope = postDraftScope(user!.id, asProfileId);
  const [draft, setDraft] = useState<PostDraft>(() => readPostDraft(scope) ?? freshPostDraft());
  const draftRef = useRef(draft);
  const { text, locked } = draft;
  const [file, setFile] = useState<File | null>(null);
  const [fileType, setFileType] = useState<MediaType | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'restore' | 'file' | 'upload' | 'save'>('restore');
  const inFlight = useRef(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    let active = true;
    readPostDraftFile(scope, draftRef.current).then(f => {
      if (!active) return;
      if (!f) {
        if (draftRef.current.file && !draftRef.current.media) setError('El archivo ya no está guardado en este navegador. Vuelve a elegir el mismo archivo para continuar.');
        return;
      }
      setFile(f); setFileType(validateMedia(f).type ?? null); setPreview(URL.createObjectURL(f));
    }).catch(() => active && setError('No pudimos recuperar el archivo guardado en este navegador.'))
      .finally(() => active && setBusy(''));
    return () => { active = false; };
  }, [scope]);

  const remember = (next: PostDraft) => {
    // Persist before any network mutation. A storage failure must never send an
    // operation whose stable reference cannot be recovered after a tab closes.
    writePostDraft(scope, next);
    draftRef.current = next; setDraft(next);
  };
  const edit = (patch: Partial<PostDraft>) => {
    if (busy || preparingRef.current || draftRef.current.submitted) return;
    try { remember({ ...draftRef.current, ...patch }); setError(''); }
    catch { setError('No pudimos guardar tu borrador en este navegador. Revisa el espacio disponible antes de continuar.'); }
  };

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    let f = picked;
    e.target.value = '';
    const recovering = draftRef.current.submitted && !!draftRef.current.file && !file && !draftRef.current.media;
    if (!f || busy || inFlight.current || preparingRef.current || (draftRef.current.submitted && !recovering)) return;
    // Prepare phone photos once, before saving their exact bytes in the draft.
    if (!VIDEO_TYPES.includes(f.type) && looksLikePhoto(f)) {
      const problem = checkProfileImage(f);
      if (problem) return setError(problem);
      preparingRef.current = true; setPreparing(true);
      try { f = await shrinkPostImage(f); }
      catch (err) { return setError(t(err instanceof Error ? err.message : 'photo.unreadable')); }
      finally { preparingRef.current = false; setPreparing(false); }
    }
    const check = validateMedia(f);
    if (!check.type) return setError(check.error!);
    if (recovering && (f.type !== draftRef.current.file!.type || f.size !== draftRef.current.file!.size)) return setError('Elige el mismo archivo del borrador. Su formato y tamaño deben coincidir.');
    const previous = draftRef.current.file, uploadId = recovering ? previous!.uploadId : crypto.randomUUID();
    inFlight.current = true; setBusy('file'); setError('');
    try {
      await savePostDraftFile(scope, uploadId, f);
      remember({ ...draftRef.current, media: undefined, file: { uploadId, name: f.name, type: f.type, size: f.size, lastModified: f.lastModified } });
      setFile(f); setFileType(check.type); setPreview(URL.createObjectURL(f));
      if (previous && previous.uploadId !== uploadId) await removePostDraftFile(scope, previous.uploadId).catch(() => undefined);
    } catch {
      await removePostDraftFile(scope, uploadId).catch(() => undefined);
      setError('No pudimos conservar el archivo en este navegador. Revisa el espacio disponible e inténtalo de nuevo.');
    } finally { inFlight.current = false; setBusy(''); }
  };

  const clearFile = () => {
    if (busy || draftRef.current.submitted) return;
    const previous = draftRef.current.file;
    try { remember({ ...draftRef.current, file: undefined, media: undefined }); }
    catch { return setError('No pudimos guardar el cambio. El archivo sigue en tu borrador.'); }
    setFile(null);
    setFileType(null);
    setPreview('');
    if (previous) void removePostDraftFile(scope, previous.uploadId).catch(() => undefined);
  };

  const publish = async () => {
    if (!user || busy || inFlight.current || preparingRef.current) return;
    if (!draftRef.current.text.trim() && !draftRef.current.file && !draftRef.current.media) return setError('Escribe algo o añade una foto o video');
    if (!navigator.onLine) return setError('Estás sin conexión. Conservamos el borrador; vuelve a pulsar Publicar cuando regrese internet.');
    inFlight.current = true; setBusy('save'); setError('');
    try {
      await withPostDraftLock(scope, async () => {
        const stored = readPostDraft(scope);
        if (stored && stored.id !== draftRef.current.id) throw new Error('draft changed');
        let current = stored?.submitted ? stored : draftRef.current;
        remember(current = { ...current, submitted: true });
        let media = current.media;
        if (current.file && !media) {
          setBusy('upload');
          const selected = file ?? await readPostDraftFile(scope, current);
          if (!selected) return setError('No pudimos recuperar tu archivo. Conservamos la referencia de esta publicación para evitar repetirla.');
          const up = await socialApi.uploadMedia(user, selected, 'post', current.file.uploadId);
          if (!up.ok || !up.media) {
            if (up.error === REJECTED_MESSAGE) {
              // A rejected upload never reached addPost. Release this local
              // draft so the author can choose another file; retain the remote
              // rejection record/file as moderation evidence.
              await clearPostDraft(scope, current);
              remember({ ...freshPostDraft(), text: current.text, locked: current.locked });
              setFile(null); setFileType(null); setPreview('');
            }
            return setError(up.error || 'No se pudo subir el archivo. Puedes volver a intentarlo.');
          }
          media = up.media; remember(current = { ...current, media });
        }
        setBusy('save');
        const result = await addPost(current.text, current.locked, media, asProfileId, current.id);
        // Never delete media on an uncertain response: the post may exist.
        if (!result.ok) return setError(result.error || 'No pudimos confirmar la publicación. Vuelve a pulsar Publicar cuando tengas conexión.');
        await clearPostDraft(scope, current);
        const fresh = freshPostDraft(); draftRef.current = fresh; setDraft(fresh);
        setFile(null); setFileType(null); setPreview('');
        platformChanged();
        onPublished(!!media && media.moderation !== undefined && media.moderation !== 'approved');
      });
    } catch {
      setError('No pudimos completar la confirmación. Conservamos tu borrador; vuelve a pulsar Publicar cuando tengas conexión.');
    } finally { inFlight.current = false; setBusy(''); }
  };

  const discard = async () => {
    if (busy || draftRef.current.submitted) return;
    try {
      await clearPostDraft(scope, draftRef.current);
      const fresh = freshPostDraft(); draftRef.current = fresh; setDraft(fresh);
      setFile(null); setFileType(null); setPreview(''); setError('');
    } catch { setError('No pudimos descartar el borrador. Inténtalo de nuevo.'); }
  };
  const editingDisabled = !!busy || preparing || draft.submitted;
  const recoverFile = !busy && draft.submitted && !!draft.file && !file && !draft.media;

  return (
    <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6 border border-pink-100" data-testid="new-post">
      <h3 className="font-bold text-lg mb-1">Crear nueva publicación</h3>
      <p className="text-sm text-gray-500 mb-4">
        Sube una foto (hasta {MAX_IMAGE_MB} MB) o un video (hasta {MAX_VIDEO_MB} MB). Aparecerá en tu perfil público. Revisamos cada archivo antes de mostrarlo: no se permite desnudez ni contenido sexual.
      </p>
      {!verified && (
        <p className="text-sm text-yellow-800 bg-yellow-50 border border-yellow-200 rounded-xl px-3 py-2 mb-4" data-testid="draft-hint">
          <i aria-hidden="true" className="fas fa-id-card mr-1"></i>
          Se guardará como borrador: solo tú lo ves y se publica solo cuando verifiques tu identidad.
        </p>
      )}
      <textarea
        value={text}
        onChange={(e) => edit({ text: e.target.value })}
        disabled={editingDisabled}
        className="w-full p-4 border border-gray-200 rounded-xl resize-none h-24 focus:ring-2 focus:ring-pink-500 outline-none"
        placeholder="¿Qué quieres compartir con tus fans?"
        aria-label="Texto de la publicación"
      ></textarea>

      {preview && (
        <div className="relative mt-3 rounded-xl overflow-hidden bg-black/5" data-testid="media-preview">
          {fileType === 'video' ? (
            <video src={preview} controls playsInline className="w-full max-h-80 bg-black" />
          ) : (
            <img src={preview} alt="Vista previa" className="w-full max-h-80 object-contain" />
          )}
          <button type="button" disabled={editingDisabled} onClick={clearFile} aria-label="Quitar archivo" className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white disabled:opacity-40">
            <i aria-hidden="true" className="fas fa-times"></i>
          </button>
          <p className="text-xs text-gray-500 px-3 py-2 bg-white">{file?.name} · {((file?.size ?? 0) / 1024 / 1024).toFixed(1)} MB</p>
        </div>
      )}

      <input ref={imageInput} disabled={editingDisabled && !recoverFile} type="file" accept={PHOTO_ACCEPT} onChange={pick} className="hidden" data-testid="image-input" />
      <input ref={videoInput} disabled={editingDisabled && !recoverFile} type="file" accept={VIDEO_TYPES.join(',')} onChange={pick} className="hidden" data-testid="video-input" />
      {recoverFile && <button type="button" onClick={() => (draft.file!.type.startsWith('video/') ? videoInput : imageInput).current?.click()} className="mt-3 text-sm font-semibold underline">Recuperar archivo</button>}
      <p className="text-xs text-gray-500 mt-2" role="status">{busy === 'restore' ? 'Recuperando borrador…' : busy === 'file' ? 'Conservando archivo…' : draft.submitted ? 'Hay una publicación por confirmar. Puedes volver a pulsar Publicar; comprobaremos lo que ya se guardó.' : (text || draft.file) ? 'Borrador guardado en este navegador, solo para esta cuenta.' : ''}</p>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={editingDisabled} onClick={() => imageInput.current?.click()} className="px-3 py-2 rounded-xl border border-gray-200 text-sm text-gray-700 hover:border-pink-300 hover:text-pink-600 disabled:opacity-40">
            <i aria-hidden="true" className="fas fa-image mr-1"></i> Foto
          </button>
          <button type="button" disabled={editingDisabled} onClick={() => videoInput.current?.click()} className="px-3 py-2 rounded-xl border border-gray-200 text-sm text-gray-700 hover:border-pink-300 hover:text-pink-600 disabled:opacity-40">
            <i aria-hidden="true" className="fas fa-video mr-1"></i> Video
          </button>
          <button
            type="button"
            aria-pressed={locked}
            disabled={editingDisabled}
            onClick={() => edit({ locked: !locked })}
            className={`px-3 py-2 rounded-xl border text-sm transition ${locked ? 'border-pink-500 bg-pink-50 text-pink-600 font-medium' : 'border-gray-200 text-gray-700 hover:border-pink-300'}`}
          >
            <i aria-hidden="true" className="fas fa-lock mr-1"></i> Solo suscriptores{locked ? ' ✓' : ''}
          </button>
        </div>
        <div className="flex gap-2 justify-end">
          {!draft.submitted && (text || draft.file) && <button type="button" disabled={!!busy} onClick={discard} className="px-3 py-2 text-sm text-gray-500">Descartar borrador</button>}
          {onCancel && (
            <button type="button" disabled={!!busy} onClick={onCancel} className="px-4 py-2 text-gray-600 hover:text-gray-800">
              Continuar después
            </button>
          )}
          <button
            type="button"
            onClick={publish}
            disabled={!!busy || preparing}
            className="bg-gradient-to-r from-pink-500 to-purple-600 text-white px-6 py-2 rounded-xl font-medium hover:opacity-90 disabled:opacity-50"
          >
            {preparing ? t('photo.preparing') : busy === 'restore' ? 'Recuperando…' : busy === 'file' ? 'Conservando…' : busy === 'upload' ? 'Subiendo archivo…' : busy === 'save' ? (verified ? 'Publicando…' : 'Guardando…') : verified ? 'Publicar' : 'Guardar borrador'}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
    </div>
  );
};

// Remount on an account/profile change: never show another account's draft.
const NewPostForm: React.FC<Props> = props => {
  const { user } = useAuth();
  return user ? <PostComposer key={`${user.id}:${props.asProfileId ?? 'own'}`} {...props} /> : null;
};
export default NewPostForm;

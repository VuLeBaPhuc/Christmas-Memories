import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  INITIAL_ALBUM_PHOTOS,
  normalizeAlbumPhotos,
  type AlbumPhoto,
} from '../data/albumPhotos';
import { isSupabaseConfigured, requireSupabase, supabase } from '../lib/supabase';
import { ADMIN_EMAIL } from './authService';
import { toDbUuidOrNull } from './guestActor';
import { deleteStorageObjects, uploadPhotoDataUrlToStorage } from './storageService';

export { ADMIN_EMAIL };
export const SHARED_ALBUM_ID = 'shared';
export const MAX_SPREADS = 50;

const COLLABORATOR_PALETTE = [
  '#991B1B',
  '#1E4D38',
  '#1D4ED8',
  '#B45309',
  '#7C3AED',
  '#0F766E',
];

export interface ActorInfo {
  uid: string;
  displayName: string;
  email: string;
}

export interface AlbumPresence {
  uid: string;
  displayName: string;
  color: string;
  pageIndex: number;
  isEditingText: boolean;
  cursorOffset: number;
  selectionEndOffset: number;
  activeParagraphStart: number;
  activeParagraphEnd: number;
  updatedAtMs: number;
}

export type ActivityAction =
  | 'photo_created'
  | 'photo_moved'
  | 'photo_wish_updated'
  | 'photo_deleted'
  | 'page_text_updated'
  | 'spread_expanded'
  | 'album_reset';

export interface AlbumActivity {
  id: string;
  action: ActivityAction;
  targetType: 'photo' | 'page' | 'album';
  targetId: string;
  targetLabel: string;
  pageIndex: number;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  createdAtMs: number;
}

export interface SharedAlbumHandlers {
  onMetaUpdate: (meta: { exists: boolean; initialized: boolean; spreadCount: number }) => void;
  onPhotosUpdate: (photos: AlbumPhoto[]) => void;
  onPageTextsUpdate: (pageTexts: Record<number, string>) => void;
  onPresenceUpdate: (presences: AlbumPresence[]) => void;
  onSchemaMissing?: (missing: boolean) => void;
  onError: (error: Error) => void;
}

interface AlbumPhotoRow {
  id: string;
  album_id: string;
  title: string;
  category: AlbumPhoto['category'];
  category_label: string;
  date_label: string;
  location: string;
  image_url: string;
  storage_path: string | null;
  wish_heading: string;
  wish_message: string;
  sender: string;
  tilt_deg: number;
  page_index: number;
  pos_x: number;
  pos_y: number;
  is_custom: boolean;
  author_id: string | null;
  author_name: string;
  created_at: string;
  updated_at: string;
}

interface AlbumPageRow {
  id: string;
  album_id: string;
  page_index: number;
  text: string;
  updated_by: string | null;
  updated_by_name: string;
  updated_at: string;
}

interface AlbumActivityRow {
  id: string;
  album_id: string;
  action: ActivityAction;
  target_type: 'photo' | 'page' | 'album';
  target_id: string;
  target_label: string;
  page_index: number;
  actor_id: string | null;
  actor_name: string;
  actor_email: string;
  created_at: string;
}

let activePresenceChannel: RealtimeChannel | null = null;
let activeAlbumChannel: RealtimeChannel | null = null;
let seedingPromise: Promise<void> | null = null;
let albumSeededConfirmed = false;

export function getCollaboratorColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return COLLABORATOR_PALETTE[hash % COLLABORATOR_PALETTE.length];
}

function clampString(value: string, maxLen: number, fallback = ''): string {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function isoToMillisSafe(val: unknown): number | undefined {
  if (typeof val !== 'string' || !val) return undefined;
  const ms = Date.parse(val);
  return Number.isNaN(ms) ? undefined : ms;
}

export function isSchemaMissingError(err: unknown): boolean {
  if (!err) return false;
  const code =
    typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : String(err);
  const lower = `${code} ${msg}`.toLowerCase();

  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    lower.includes('schema_not_migrated') ||
    lower.includes('could not find the table') ||
    lower.includes('schema cache') ||
    (lower.includes('relation') && lower.includes('does not exist'))
  );
}

export function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('permission_denied') ||
    lower.includes('row-level security') ||
    lower.includes('42501') ||
    lower.includes('not null') ||
    lower.includes('foreign key') ||
    lower.includes('violates check constraint')
  );
}

function toNormalizedError(err: unknown, context: string): Error {
  if (err && typeof err === 'object') {
    const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    const message = 'message' in err ? String((err as { message?: unknown }).message || '') : '';
    const lower = `${code} ${message}`.toLowerCase();

    if (isSchemaMissingError(err)) {
      return new Error(
        `SCHEMA_NOT_MIGRATED (${context}): ${message || 'Supabase tables have not been created yet.'}`
      );
    }

    if (
      code === '42501' ||
      lower.includes('row-level security') ||
      lower.includes('permission') ||
      lower.includes('not allowed') ||
      lower.includes('jwt')
    ) {
      return new Error(`PERMISSION_DENIED (${context}): ${message || 'Insufficient permissions.'}`);
    }

    if (
      lower.includes('failed to fetch') ||
      lower.includes('network') ||
      lower.includes('fetcherror')
    ) {
      return new Error(`NETWORK_ERROR (${context}): ${message}`);
    }

    if (message) {
      return new Error(`${context}: ${message}`);
    }
  }

  return err instanceof Error ? err : new Error(`${context}: ${String(err)}`);
}

function mapPhotoRowToModel(row: AlbumPhotoRow): Partial<AlbumPhoto> {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    categoryLabel: row.category_label,
    dateLabel: row.date_label,
    location: row.location,
    imageUrl: row.image_url,
    storagePath: row.storage_path ?? undefined,
    wishHeading: row.wish_heading,
    wishMessage: row.wish_message,
    sender: row.sender ?? '',
    tiltDeg: Number(row.tilt_deg),
    pageIndex: Number(row.page_index),
    posX: Number(row.pos_x),
    posY: Number(row.pos_y),
    isCustom: Boolean(row.is_custom),
    authorUid: row.author_id ?? undefined,
    authorName: row.author_name || undefined,
    createdAtMs: isoToMillisSafe(row.created_at),
    updatedAtMs: isoToMillisSafe(row.updated_at),
  };
}

function sanitizePhotoPayload(
  photo: AlbumPhoto,
  actor: ActorInfo,
  overrides?: { imageUrl?: string; storagePath?: string | null }
) {
  const safeId = photo.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || `photo-${Date.now()}`;
  const validCats: AlbumPhoto['category'][] = ['gathering', 'winter', 'lights', 'gifts'];
  const safeCat = validCats.includes(photo.category) ? photo.category : 'gathering';

  return {
    id: safeId,
    album_id: SHARED_ALBUM_ID,
    title: clampString(photo.title, 120, 'Kỷ niệm Giáng sinh'),
    category: safeCat,
    category_label: clampString(photo.categoryLabel, 40, 'Kỷ niệm'),
    date_label: clampString(photo.dateLabel, 60, '24 Tháng 12'),
    location: clampString(photo.location, 80, 'Mùa đông'),
    image_url: (overrides?.imageUrl ?? photo.imageUrl).slice(0, 450000),
    storage_path: overrides?.storagePath !== undefined ? overrides.storagePath : photo.storagePath ?? null,
    wish_heading: clampString(photo.wishHeading, 140, 'Kỷ niệm Giáng sinh'),
    wish_message: clampString(photo.wishMessage, 1500, 'Giáng sinh an lành'),
    sender: photo.sender.trim().slice(0, 80),
    tilt_deg: Math.max(-25, Math.min(25, Number(photo.tiltDeg.toFixed(1)))),
    page_index: Math.max(0, Math.min(99, Math.round(photo.pageIndex))),
    pos_x: Math.max(0, Math.min(100, Number(photo.posX.toFixed(1)))),
    pos_y: Math.max(0, Math.min(100, Number(photo.posY.toFixed(1)))),
    is_custom: Boolean(photo.isCustom),
    author_id: toDbUuidOrNull(actor.uid),
    author_name: clampString(actor.displayName, 80, 'Khách'),
  };
}

function buildActivityRow(
  actor: ActorInfo,
  action: ActivityAction,
  targetType: 'photo' | 'page' | 'album',
  targetId: string,
  targetLabel: string,
  pageIndex: number
) {
  const id = `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`.slice(0, 128);
  return {
    id,
    album_id: SHARED_ALBUM_ID,
    action,
    target_type: targetType,
    target_id: clampString(targetId, 128, 'shared'),
    target_label: clampString(targetLabel, 140, 'Photobook'),
    page_index: Math.max(-1, Math.min(99, Math.round(pageIndex))),
    actor_id: toDbUuidOrNull(actor.uid),
    actor_name: clampString(actor.displayName, 80, 'Khách'),
    actor_email: (actor.email || '').trim().slice(0, 160),
  };
}

async function recordActivitySafe(row: ReturnType<typeof buildActivityRow>): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('album_activities').insert(row);
  if (error) {
    console.warn('Activity insert failed:', error.message);
  }
}

export function subscribeSharedAlbum(handlers: SharedAlbumHandlers): () => void {
  if (!isSupabaseConfigured || !supabase) {
    handlers.onMetaUpdate({ exists: false, initialized: false, spreadCount: 2 });
    handlers.onPhotosUpdate([]);
    handlers.onPageTextsUpdate({});
    handlers.onPresenceUpdate([]);
    return () => {};
  }

  const client = supabase;
  let disposed = false;

  const fetchMeta = async () => {
    const { data, error } = await client
      .from('albums')
      .select('id, initialized, spread_count')
      .eq('id', SHARED_ALBUM_ID)
      .maybeSingle();

    if (disposed) return;
    if (error) {
      if (isSchemaMissingError(error)) {
        handlers.onSchemaMissing?.(true);
        handlers.onMetaUpdate({ exists: false, initialized: false, spreadCount: 2 });
        return;
      }
      handlers.onError(toNormalizedError(error, 'albums.select'));
      return;
    }

    handlers.onSchemaMissing?.(false);

    if (!data) {
      albumSeededConfirmed = false;
      handlers.onMetaUpdate({ exists: false, initialized: false, spreadCount: 2 });
      return;
    }

    if (data.initialized) {
      albumSeededConfirmed = true;
    }

    const spreadCount =
      typeof data.spread_count === 'number'
        ? Math.min(MAX_SPREADS, Math.max(2, Math.floor(data.spread_count)))
        : 2;
    handlers.onMetaUpdate({
      exists: true,
      initialized: Boolean(data.initialized),
      spreadCount,
    });
  };

  let latestPhotos: AlbumPhoto[] = [];

  const fetchPhotos = async () => {
    const { data, error } = await client
      .from('album_photos')
      .select('*')
      .eq('album_id', SHARED_ALBUM_ID)
      .limit(120);

    if (disposed) return;
    if (error) {
      if (isSchemaMissingError(error)) {
        handlers.onSchemaMissing?.(true);
        handlers.onPhotosUpdate([]);
        return;
      }
      handlers.onError(toNormalizedError(error, 'album_photos.select'));
      return;
    }

    handlers.onSchemaMissing?.(false);

    const rawItems = ((data as AlbumPhotoRow[] | null) ?? []).map(mapPhotoRowToModel);
    const normalized = normalizeAlbumPhotos(rawItems).sort((a, b) => {
      if (a.pageIndex !== b.pageIndex) return a.pageIndex - b.pageIndex;
      if (a.posY !== b.posY) return a.posY - b.posY;
      return a.id.localeCompare(b.id);
    });
    latestPhotos = normalized;
    handlers.onPhotosUpdate(normalized);
  };

  const fetchPages = async () => {
    const { data, error } = await client
      .from('album_pages')
      .select('page_index, text')
      .eq('album_id', SHARED_ALBUM_ID)
      .limit(100);

    if (disposed) return;
    if (error) {
      if (isSchemaMissingError(error)) {
        handlers.onSchemaMissing?.(true);
        handlers.onPageTextsUpdate({});
        return;
      }
      handlers.onError(toNormalizedError(error, 'album_pages.select'));
      return;
    }

    handlers.onSchemaMissing?.(false);

    const nextTexts: Record<number, string> = {};
    ((data as Pick<AlbumPageRow, 'page_index' | 'text'>[] | null) ?? []).forEach((row) => {
      if (
        typeof row.page_index === 'number' &&
        row.page_index >= 0 &&
        row.page_index <= 99 &&
        typeof row.text === 'string' &&
        row.text.length > 0
      ) {
        nextTexts[row.page_index] = row.text;
      }
    });
    handlers.onPageTextsUpdate(nextTexts);
  };

  const fetchAll = () => {
    void fetchMeta();
    void fetchPhotos();
    void fetchPages();
  };

  fetchAll();

  const dbChannel = client
    .channel('album:shared:changes', {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'photo-moved' }, ({ payload }) => {
      if (disposed || !payload || typeof payload.id !== 'string') return;
      const nextPage = typeof payload.pageIndex === 'number' ? payload.pageIndex : null;
      const nextX = typeof payload.posX === 'number' ? payload.posX : null;
      const nextY = typeof payload.posY === 'number' ? payload.posY : null;
      if (nextPage === null || nextX === null || nextY === null) return;

      let changed = false;
      latestPhotos = latestPhotos.map((p) => {
        if (p.id !== payload.id) return p;
        changed = true;
        return { ...p, pageIndex: nextPage, posX: nextX, posY: nextY };
      });
      if (changed) {
        handlers.onPhotosUpdate(latestPhotos);
      }
    })
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'albums', filter: `id=eq.${SHARED_ALBUM_ID}` },
      () => {
        void fetchMeta();
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'album_photos',
        filter: `album_id=eq.${SHARED_ALBUM_ID}`,
      },
      () => {
        void fetchPhotos();
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'album_pages',
        filter: `album_id=eq.${SHARED_ALBUM_ID}`,
      },
      () => {
        void fetchPages();
      }
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        // Re-sync after initial connect or WebSocket reconnect to recover missed events
        fetchAll();
      }
    });

  activeAlbumChannel = dbChannel;
  const presenceChannel = client.channel('album:shared:presence');
  activePresenceChannel = presenceChannel;

  const emitPresenceList = () => {
    if (disposed) return;
    const state = presenceChannel.presenceState<AlbumPresence>();
    const byUid = new Map<string, AlbumPresence>();

    Object.values(state).forEach((entries) => {
      entries.forEach((item) => {
        if (typeof item?.uid !== 'string' || typeof item?.displayName !== 'string') return;
        const normalized: AlbumPresence = {
          uid: item.uid,
          displayName: item.displayName,
          color: typeof item.color === 'string' ? item.color : getCollaboratorColor(item.uid),
          pageIndex: typeof item.pageIndex === 'number' ? item.pageIndex : 0,
          isEditingText: Boolean(item.isEditingText),
          cursorOffset: typeof item.cursorOffset === 'number' ? item.cursorOffset : 0,
          selectionEndOffset:
            typeof item.selectionEndOffset === 'number' ? item.selectionEndOffset : 0,
          activeParagraphStart:
            typeof item.activeParagraphStart === 'number' ? item.activeParagraphStart : 0,
          activeParagraphEnd:
            typeof item.activeParagraphEnd === 'number' ? item.activeParagraphEnd : 0,
          updatedAtMs: typeof item.updatedAtMs === 'number' ? item.updatedAtMs : Date.now(),
        };
        const existing = byUid.get(normalized.uid);
        if (!existing || normalized.updatedAtMs >= existing.updatedAtMs) {
          byUid.set(normalized.uid, normalized);
        }
      });
    });

    handlers.onPresenceUpdate(Array.from(byUid.values()));
  };

  presenceChannel
    .on('presence', { event: 'sync' }, emitPresenceList)
    .on('presence', { event: 'join' }, emitPresenceList)
    .on('presence', { event: 'leave' }, emitPresenceList)
    .subscribe();

  return () => {
    disposed = true;
    if (activeAlbumChannel === dbChannel) {
      activeAlbumChannel = null;
    }
    if (activePresenceChannel === presenceChannel) {
      activePresenceChannel = null;
    }
    void client.removeChannel(dbChannel);
    void client.removeChannel(presenceChannel);
  };
}

export function subscribeSharedActivities(handlers: {
  onActivitiesUpdate: (activities: AlbumActivity[]) => void;
  onError: (error: Error) => void;
}): () => void {
  if (!isSupabaseConfigured || !supabase) {
    handlers.onActivitiesUpdate([]);
    return () => {};
  }

  const client = supabase;
  let disposed = false;

  const fetchActivities = async () => {
    const { data, error } = await client
      .from('album_activities')
      .select('*')
      .eq('album_id', SHARED_ALBUM_ID)
      .order('created_at', { ascending: false })
      .limit(100);

    if (disposed) return;
    if (error) {
      handlers.onError(toNormalizedError(error, 'album_activities.select'));
      return;
    }

    const items: AlbumActivity[] = ((data as AlbumActivityRow[] | null) ?? []).map((row) => ({
      id: row.id,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      targetLabel: row.target_label,
      pageIndex: row.page_index,
      actorUid: row.actor_id ?? '',
      actorName: row.actor_name,
      actorEmail: row.actor_email || '',
      createdAtMs: isoToMillisSafe(row.created_at) ?? Date.now(),
    }));

    handlers.onActivitiesUpdate(items);
  };

  void fetchActivities();

  const channel = client
    .channel('album:shared:activities')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'album_activities',
        filter: `album_id=eq.${SHARED_ALBUM_ID}`,
      },
      () => {
        void fetchActivities();
      }
    )
    .subscribe();

  return () => {
    disposed = true;
    void client.removeChannel(channel);
  };
}

export async function ensureSharedAlbumSeeded(actor: ActorInfo): Promise<void> {
  if (albumSeededConfirmed) {
    return;
  }
  if (seedingPromise) {
    return seedingPromise;
  }

  seedingPromise = (async () => {
    const client = requireSupabase();
    const { data: existing, error: fetchError } = await client
      .from('albums')
      .select('id, initialized')
      .eq('id', SHARED_ALBUM_ID)
      .maybeSingle();

    if (fetchError) {
      throw toNormalizedError(fetchError, 'albums.get');
    }

    if (existing?.initialized) {
      albumSeededConfirmed = true;
      return;
    }

    if (!existing) {
      const { error: insertAlbumError } = await client.from('albums').insert({
        id: SHARED_ALBUM_ID,
        spread_count: 2,
        initialized: true,
        owner_id: toDbUuidOrNull(actor.uid),
      });

      // Ignore duplicate PK race if another collaborator initialized simultaneously
      if (insertAlbumError && insertAlbumError.code !== '23505') {
        throw toNormalizedError(insertAlbumError, 'albums.insert');
      }
    } else {
      const { error: updateAlbumError } = await client
        .from('albums')
        .update({ initialized: true })
        .eq('id', SHARED_ALBUM_ID);

      if (updateAlbumError) {
        throw toNormalizedError(updateAlbumError, 'albums.update');
      }
    }

    const seedRows = INITIAL_ALBUM_PHOTOS.map((photo) =>
      sanitizePhotoPayload(
        { ...photo, isCustom: false },
        { uid: actor.uid, displayName: 'Hệ thống', email: actor.email }
      )
    );

    const { error: seedError } = await client
      .from('album_photos')
      .upsert(seedRows, { onConflict: 'id', ignoreDuplicates: true });

    if (seedError) {
      throw toNormalizedError(seedError, 'album_photos.seed');
    }
    albumSeededConfirmed = true;
  })();

  try {
    await seedingPromise;
  } finally {
    seedingPromise = null;
  }
}

export async function createSharedPhoto(photo: AlbumPhoto, actor: ActorInfo): Promise<void> {
  await ensureSharedAlbumSeeded(actor);
  const client = requireSupabase();

  const basePayload = sanitizePhotoPayload({ ...photo, isCustom: true }, actor);
  let uploadedStoragePath: string | null = null;
  let resolvedImageUrl = basePayload.image_url;

  if (resolvedImageUrl.startsWith('data:image/')) {
    const uploaded = await uploadPhotoDataUrlToStorage(resolvedImageUrl, actor.uid, basePayload.id);
    resolvedImageUrl = uploaded.publicUrl;
    uploadedStoragePath = uploaded.storagePath;
  }

  const rowToInsert = {
    ...basePayload,
    image_url: resolvedImageUrl,
    storage_path: uploadedStoragePath,
  };

  const { error } = await client.from('album_photos').insert(rowToInsert);
  if (error) {
    if (uploadedStoragePath) {
      await deleteStorageObjects([uploadedStoragePath]);
    }
    throw toNormalizedError(error, 'album_photos.insert');
  }

  await recordActivitySafe(
    buildActivityRow(
      actor,
      'photo_created',
      'photo',
      rowToInsert.id,
      `${rowToInsert.title} (Trang ${rowToInsert.page_index + 1})`,
      rowToInsert.page_index
    )
  );
}

export async function moveSharedPhoto(
  photoId: string,
  photoTitle: string,
  targetPageIndex: number,
  posX: number,
  posY: number,
  actor: ActorInfo
): Promise<void> {
  await ensureSharedAlbumSeeded(actor);
  const client = requireSupabase();
  const safePage = Math.max(0, Math.min(99, Math.round(targetPageIndex)));
  const safeX = Math.max(0, Math.min(100, Number(posX.toFixed(1))));
  const safeY = Math.max(0, Math.min(100, Number(posY.toFixed(1))));

  if (activeAlbumChannel) {
    void activeAlbumChannel.send({
      type: 'broadcast',
      event: 'photo-moved',
      payload: {
        id: photoId,
        pageIndex: safePage,
        posX: safeX,
        posY: safeY,
      },
    });
  }

  const { error } = await client
    .from('album_photos')
    .update({
      page_index: safePage,
      pos_x: safeX,
      pos_y: safeY,
    })
    .eq('id', photoId)
    .eq('album_id', SHARED_ALBUM_ID);

  if (error) {
    throw toNormalizedError(error, 'album_photos.move');
  }

  void recordActivitySafe(
    buildActivityRow(
      actor,
      'photo_moved',
      'photo',
      photoId,
      `${photoTitle} → Trang ${safePage + 1}`,
      safePage
    )
  );
}

export async function updateSharedPhotoWish(
  photoId: string,
  photoTitle: string,
  pageIndex: number,
  wishHeading: string,
  wishMessage: string,
  sender: string,
  actor: ActorInfo
): Promise<void> {
  await ensureSharedAlbumSeeded(actor);
  const client = requireSupabase();

  const { error } = await client
    .from('album_photos')
    .update({
      wish_heading: clampString(wishHeading, 140, 'Kỷ niệm Giáng sinh'),
      wish_message: clampString(wishMessage, 1500, 'Giáng sinh an lành'),
      sender: sender.trim().slice(0, 80),
    })
    .eq('id', photoId)
    .eq('album_id', SHARED_ALBUM_ID);

  if (error) {
    throw toNormalizedError(error, 'album_photos.updateWish');
  }

  await recordActivitySafe(
    buildActivityRow(
      actor,
      'photo_wish_updated',
      'photo',
      photoId,
      `${photoTitle} (Trang ${pageIndex + 1})`,
      pageIndex
    )
  );
}

export async function deleteSharedPhoto(
  photoId: string,
  photoTitle: string,
  pageIndex: number,
  actor: ActorInfo
): Promise<void> {
  const client = requireSupabase();

  const { data: deletedRows, error } = await client
    .from('album_photos')
    .delete()
    .eq('id', photoId)
    .eq('album_id', SHARED_ALBUM_ID)
    .select('storage_path');

  if (error) {
    throw toNormalizedError(error, 'album_photos.delete');
  }

  const storagePaths = ((deletedRows as { storage_path: string | null }[] | null) ?? []).map(
    (r) => r.storage_path
  );
  await deleteStorageObjects(storagePaths);

  await recordActivitySafe(
    buildActivityRow(
      actor,
      'photo_deleted',
      'photo',
      photoId,
      `${photoTitle} (Trang ${pageIndex + 1})`,
      pageIndex
    )
  );
}

export async function saveSharedPageText(
  pageIndex: number,
  text: string,
  actor: ActorInfo,
  options?: { recordActivity?: boolean }
): Promise<void> {
  await ensureSharedAlbumSeeded(actor);
  const client = requireSupabase();
  const safePageIndex = Math.max(0, Math.min(99, Math.round(pageIndex)));
  const pageId = `page_${safePageIndex}`;
  const boundedText = text.slice(0, 10000);
  const shouldLog = Boolean(options?.recordActivity);

  if (boundedText.length === 0) {
    const { data: deletedRows, error } = await client
      .from('album_pages')
      .delete()
      .eq('id', pageId)
      .eq('album_id', SHARED_ALBUM_ID)
      .select('id');

    if (error) {
      throw toNormalizedError(error, 'album_pages.delete');
    }

    if (shouldLog && deletedRows && deletedRows.length > 0) {
      await recordActivitySafe(
        buildActivityRow(
          actor,
          'page_text_updated',
          'page',
          pageId,
          `Xóa văn bản ở Trang ${safePageIndex + 1}`,
          safePageIndex
        )
      );
    }
    return;
  }

  const { error } = await client.from('album_pages').upsert(
    {
      id: pageId,
      album_id: SHARED_ALBUM_ID,
      page_index: safePageIndex,
      text: boundedText,
      updated_by: toDbUuidOrNull(actor.uid),
      updated_by_name: clampString(actor.displayName, 80, 'Khách'),
    },
    { onConflict: 'id' }
  );

  if (error) {
    throw toNormalizedError(error, 'album_pages.upsert');
  }

  if (shouldLog) {
    const preview = boundedText.replace(/\s+/g, ' ').trim().slice(0, 52);
    await recordActivitySafe(
      buildActivityRow(
        actor,
        'page_text_updated',
        'page',
        pageId,
        `Trang ${safePageIndex + 1}${preview ? `: “${preview}${boundedText.length > 52 ? '…' : ''}”` : ''}`,
        safePageIndex
      )
    );
  }
}

export async function expandSharedSpreadCount(
  nextSpreadCount: number,
  actor: ActorInfo
): Promise<void> {
  await ensureSharedAlbumSeeded(actor);
  const client = requireSupabase();
  const clamped = Math.min(MAX_SPREADS, Math.max(2, Math.floor(nextSpreadCount)));

  const { error } = await client
    .from('albums')
    .update({ spread_count: clamped })
    .eq('id', SHARED_ALBUM_ID);

  if (error) {
    throw toNormalizedError(error, 'albums.expandSpreads');
  }

  await recordActivitySafe(
    buildActivityRow(
      actor,
      'spread_expanded',
      'album',
      SHARED_ALBUM_ID,
      `Mở rộng lên ${clamped * 2} trang`,
      clamped * 2 - 1
    )
  );
}

export async function resetSharedAlbum(actor: ActorInfo): Promise<void> {
  albumSeededConfirmed = false;
  const client = requireSupabase();
  const defaultIds = INITIAL_ALBUM_PHOTOS.map((p) => p.id);

  // 1. Collect any uploaded Storage paths before removing custom rows
  const { data: existingPhotos, error: listPhotosError } = await client
    .from('album_photos')
    .select('id, storage_path')
    .eq('album_id', SHARED_ALBUM_ID);

  if (listPhotosError) {
    throw toNormalizedError(listPhotosError, 'album_photos.listForReset');
  }

  const defaultIdSet = new Set(defaultIds);
  const customPhotos = ((existingPhotos as { id: string; storage_path: string | null }[] | null) ?? []).filter(
    (p) => !defaultIdSet.has(p.id)
  );
  const storagePathsToRemove = customPhotos.map((p) => p.storage_path);

  // 2. Reset album metadata
  const { data: existingAlbum } = await client
    .from('albums')
    .select('id')
    .eq('id', SHARED_ALBUM_ID)
    .maybeSingle();

  if (!existingAlbum) {
    const { error: insertError } = await client.from('albums').insert({
      id: SHARED_ALBUM_ID,
      spread_count: 2,
      initialized: true,
      owner_id: toDbUuidOrNull(actor.uid),
    });
    if (insertError) throw toNormalizedError(insertError, 'albums.resetInsert');
  } else {
    const { error: updateError } = await client
      .from('albums')
      .update({ spread_count: 2, initialized: true })
      .eq('id', SHARED_ALBUM_ID);
    if (updateError) throw toNormalizedError(updateError, 'albums.resetUpdate');
  }

  // 3. Delete custom photos & all page texts
  if (customPhotos.length > 0) {
    const { error: delPhotosError } = await client
      .from('album_photos')
      .delete()
      .in(
        'id',
        customPhotos.map((p) => p.id)
      );
    if (delPhotosError) throw toNormalizedError(delPhotosError, 'album_photos.resetDelete');
  }

  const { error: delPagesError } = await client
    .from('album_pages')
    .delete()
    .eq('album_id', SHARED_ALBUM_ID);
  if (delPagesError) throw toNormalizedError(delPagesError, 'album_pages.resetDelete');

  await client
    .from('collaborative_documents')
    .delete()
    .eq('album_id', SHARED_ALBUM_ID);

  // 4. Restore default sample photos cleanly
  const defaultRows = INITIAL_ALBUM_PHOTOS.map((photo) =>
    sanitizePhotoPayload(
      { ...photo, isCustom: false },
      { uid: actor.uid, displayName: 'Hệ thống', email: actor.email },
      { storagePath: null }
    )
  );

  const { error: restoreError } = await client
    .from('album_photos')
    .upsert(defaultRows, { onConflict: 'id' });
  if (restoreError) throw toNormalizedError(restoreError, 'album_photos.resetRestore');

  // 5. Clean up Storage objects & record audit activity
  await deleteStorageObjects(storagePathsToRemove);

  await recordActivitySafe(
    buildActivityRow(
      actor,
      'album_reset',
      'album',
      SHARED_ALBUM_ID,
      'Khôi phục album mặc định',
      -1
    )
  );
}

export async function upsertSharedPresence(
  actor: ActorInfo,
  payload: {
    pageIndex: number;
    isEditingText: boolean;
    cursorOffset: number;
    selectionEndOffset: number;
    activeParagraphStart: number;
    activeParagraphEnd: number;
  }
): Promise<void> {
  if (!activePresenceChannel) return;

  const clampedStart = Math.max(0, Math.min(10000, Math.round(payload.activeParagraphStart)));
  const clampedEnd = Math.max(
    clampedStart,
    Math.min(10000, Math.round(payload.activeParagraphEnd))
  );

  const presencePayload: AlbumPresence = {
    uid: actor.uid,
    displayName: clampString(actor.displayName, 80, 'Thành viên'),
    color: getCollaboratorColor(actor.uid),
    pageIndex: Math.max(0, Math.min(99, Math.round(payload.pageIndex))),
    isEditingText: Boolean(payload.isEditingText),
    cursorOffset: Math.max(0, Math.min(10000, Math.round(payload.cursorOffset))),
    selectionEndOffset: Math.max(0, Math.min(10000, Math.round(payload.selectionEndOffset))),
    activeParagraphStart: clampedStart,
    activeParagraphEnd: clampedEnd,
    updatedAtMs: Date.now(),
  };

  try {
    await activePresenceChannel.track(presencePayload);
  } catch {
    // Presence is ephemeral; ignore transient reconnect track failures silently
  }
}

export async function clearSharedPresence(): Promise<void> {
  if (!activePresenceChannel) return;
  try {
    await activePresenceChannel.untrack();
  } catch {
    // Ignore cleanup errors on unload/signout
  }
}

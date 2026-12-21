import * as Y from 'yjs';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase';
import { toDbUuidOrNull } from './guestActor';
import { ensureSharedAlbumSeeded, type ActorInfo } from './sharedAlbumService';

/**
 * Yjs CRDT + Supabase Realtime Broadcast + PostgreSQL Incremental Persistence
 *
 * - Every keystroke computes a minimal prefix/suffix diff on `Y.Text` and broadcasts
 *   the incremental binary Yjs delta immediately via Supabase Realtime Broadcast.
 * - Buffered Yjs binary deltas are merged (`Y.mergeUpdates`) and persisted incrementally
 *   to `collaborative_document_updates` every ~800ms (and flushed on blur/disconnect),
 *   with periodic snapshot compaction into `collaborative_documents`.
 */

export const COLLAB_DOC_COMPACT_THRESHOLD = 40;
const DB_PERSIST_BATCH_MS = 800;

export interface YTextDeltaOp {
  retain?: number;
  insert?: string | object;
  delete?: number;
}

export interface CollaborativeSyncSession {
  doc: Y.Doc;
  text: Y.Text;
  documentKey: string;
  getText: () => string;
  applyLocalText: (nextText: string) => void;
  flushPendingUpdates: () => Promise<void>;
  disconnect: () => Promise<void>;
}

export function buildPageDocumentKey(pageIndex: number): string {
  const safe = Math.max(0, Math.min(99, Math.round(pageIndex)));
  return `album:shared:page:${safe}`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hexByteaToUint8(hexValue: unknown): Uint8Array | null {
  if (!hexValue) return null;
  if (hexValue instanceof Uint8Array) return hexValue;
  if (typeof hexValue !== 'string') return null;

  if (hexValue.startsWith('\\x')) {
    const clean = hexValue.slice(2);
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i += 1) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  return base64ToUint8(hexValue);
}

function uint8ToPostgresHex(bytes: Uint8Array): string {
  let hex = '\\x';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function applyTextDiffToYText(yDoc: Y.Doc, yText: Y.Text, nextText: string): void {
  const prevText = yText.toString();
  if (prevText === nextText) return;

  let start = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (start < minLen && prevText.charCodeAt(start) === nextText.charCodeAt(start)) {
    start += 1;
  }

  let prevEnd = prevText.length;
  let nextEnd = nextText.length;
  while (
    prevEnd > start &&
    nextEnd > start &&
    prevText.charCodeAt(prevEnd - 1) === nextText.charCodeAt(nextEnd - 1)
  ) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  yDoc.transact(() => {
    if (prevEnd > start) {
      yText.delete(start, prevEnd - start);
    }
    if (nextEnd > start) {
      yText.insert(start, nextText.slice(start, nextEnd));
    }
  }, 'local-input');
}

async function fetchCollaborativeDocumentRecord(pageIndex: number): Promise<{
  id: string;
  snapshotState: Uint8Array | null;
  updates: Uint8Array[];
}> {
  const client = requireSupabase();
  const safePage = Math.max(0, Math.min(99, Math.round(pageIndex)));
  const documentKey = buildPageDocumentKey(safePage);

  const { data: existing, error: fetchError } = await client
    .from('collaborative_documents')
    .select('id, snapshot_state')
    .eq('document_key', documentKey)
    .maybeSingle();

  if (fetchError) {
    throw fetchError;
  }

  if (!existing?.id) {
    return { id: '', snapshotState: null, updates: [] };
  }

  const docId = existing.id as string;
  const snapshotState = hexByteaToUint8(existing.snapshot_state);

  const { data: updateRows, error: updatesError } = await client
    .from('collaborative_document_updates')
    .select('update_payload')
    .eq('document_id', docId)
    .order('id', { ascending: true })
    .limit(500);

  if (updatesError) throw updatesError;

  const updates = (updateRows || [])
    .map((r) => hexByteaToUint8(r.update_payload))
    .filter((u): u is Uint8Array => Boolean(u && u.length > 0));

  return { id: docId, snapshotState, updates };
}

async function createCollaborativeDocumentIfMissing(
  pageIndex: number,
  actor: ActorInfo,
  initialText: string
): Promise<{ id: string; snapshotState: Uint8Array | null }> {
  await ensureSharedAlbumSeeded(actor);
  const client = requireSupabase();
  const safePage = Math.max(0, Math.min(99, Math.round(pageIndex)));
  const documentKey = buildPageDocumentKey(safePage);

  // Build initial snapshot atomically if there was legacy plain text in album_pages
  let initialSnapshotHex: string | null = null;
  let initialVectorHex: string | null = null;
  if (initialText.length > 0) {
    const seedDoc = new Y.Doc();
    seedDoc.getText('content').insert(0, initialText);
    initialSnapshotHex = uint8ToPostgresHex(Y.encodeStateAsUpdate(seedDoc));
    initialVectorHex = uint8ToPostgresHex(Y.encodeStateVector(seedDoc));
    seedDoc.destroy();
  }

  const { data: inserted, error: insertError } = await client
    .from('collaborative_documents')
    .insert({
      document_key: documentKey,
      album_id: 'shared',
      page_index: safePage,
      snapshot_state: initialSnapshotHex,
      state_vector: initialVectorHex,
      updated_by: toDbUuidOrNull(actor.uid),
    })
    .select('id, snapshot_state')
    .single();

  if (!insertError && inserted) {
    return {
      id: inserted.id as string,
      snapshotState: hexByteaToUint8(inserted.snapshot_state),
    };
  }

  // Handle unique race condition cleanly if another editor created it simultaneously
  if (insertError?.code === '23505') {
    const { data: refetched, error: refetchErr } = await client
      .from('collaborative_documents')
      .select('id, snapshot_state')
      .eq('document_key', documentKey)
      .single();
    if (refetchErr) throw refetchErr;
    return {
      id: refetched.id as string,
      snapshotState: hexByteaToUint8(refetched.snapshot_state),
    };
  }

  if (insertError) throw insertError;
  throw new Error('Could not initialize collaborative document record.');
}

async function compactCollaborativeDocument(
  documentId: string,
  doc: Y.Doc,
  actorUid: string
): Promise<void> {
  const client = requireSupabase();
  const fullState = Y.encodeStateAsUpdate(doc);
  const stateVector = Y.encodeStateVector(doc);

  await client
    .from('collaborative_documents')
    .update({
      snapshot_state: uint8ToPostgresHex(fullState),
      state_vector: uint8ToPostgresHex(stateVector),
      updated_by: toDbUuidOrNull(actorUid),
    })
    .eq('id', documentId);
}

export async function openCollaborativePageSession(options: {
  pageIndex: number;
  actor?: ActorInfo | null;
  fallbackText?: string;
  onRemoteTextChange: (nextText: string, delta: YTextDeltaOp[]) => void;
  onHydrated?: (hydratedText: string, hasDurableContent: boolean) => void;
}): Promise<CollaborativeSyncSession> {
  const documentKey = buildPageDocumentKey(options.pageIndex);
  const doc = new Y.Doc();
  const yText = doc.getText('content');

  if (!isSupabaseConfigured) {
    return {
      doc,
      text: yText,
      documentKey,
      getText: () => yText.toString(),
      applyLocalText: (nextText: string) => applyTextDiffToYText(doc, yText, nextText),
      flushPendingUpdates: async () => {},
      disconnect: async () => {
        doc.destroy();
      },
    };
  }

  const client = requireSupabase();
  let disposed = false;
  let documentId = '';
  let persistedUpdateCount = 0;
  let bufferedDeltas: Uint8Array[] = [];
  let persistTimer: number | null = null;
  let isPersisting = false;
  let ensuringDocPromise: Promise<string> | null = null;

  const ensureDocId = async (): Promise<string> => {
    if (documentId) return documentId;
    if (!options.actor) return '';
    if (ensuringDocPromise) return ensuringDocPromise;

    ensuringDocPromise = (async () => {
      try {
        const created = await createCollaborativeDocumentIfMissing(
          options.pageIndex,
          options.actor!,
          options.fallbackText || ''
        );
        documentId = created.id;
        if (!disposed && created.snapshotState && yText.length === 0) {
          Y.applyUpdate(doc, created.snapshotState, 'postgres-snapshot');
        }
        return documentId;
      } catch {
        return '';
      } finally {
        ensuringDocPromise = null;
      }
    })();

    return ensuringDocPromise;
  };

  // 1. Hydrate existing durable snapshot + incremental updates (fail-soft if tables missing)
  try {
    const durable = await fetchCollaborativeDocumentRecord(options.pageIndex);
    if (!disposed) {
      documentId = durable.id;
      persistedUpdateCount = durable.updates.length;
      if (durable.snapshotState) {
        Y.applyUpdate(doc, durable.snapshotState, 'postgres-snapshot');
      }
      for (const delta of durable.updates) {
        Y.applyUpdate(doc, delta, 'postgres-update');
      }

      const hasDurable = Boolean(durable.id && (durable.snapshotState || durable.updates.length > 0));
      if (!hasDurable && options.fallbackText && yText.length === 0) {
        // Seed local Y.Text view from existing album_pages text if no Yjs row exists yet
        doc.transact(() => {
          yText.insert(0, options.fallbackText || '');
        }, 'fallback-seed');
      }
      options.onHydrated?.(yText.toString(), hasDurable);
    }
  } catch {
    if (!disposed && options.fallbackText && yText.length === 0) {
      doc.transact(() => {
        yText.insert(0, options.fallbackText || '');
      }, 'fallback-seed');
      options.onHydrated?.(yText.toString(), false);
    }
  }

  const flushPendingUpdates = async (): Promise<void> => {
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (!options.actor || bufferedDeltas.length === 0 || isPersisting) return;

    const batch = bufferedDeltas;
    bufferedDeltas = [];
    isPersisting = true;

    try {
      const targetDocId = await ensureDocId();
      if (!targetDocId) return;

      const merged = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch);
      if (merged.length === 0) return;

      const { error } = await client.from('collaborative_document_updates').insert({
        document_id: targetDocId,
        update_payload: uint8ToPostgresHex(merged),
        author_id: toDbUuidOrNull(options.actor.uid),
      });

      if (!error) {
        persistedUpdateCount += 1;
        if (persistedUpdateCount >= COLLAB_DOC_COMPACT_THRESHOLD) {
          await compactCollaborativeDocument(targetDocId, doc, options.actor.uid);
          persistedUpdateCount = 0;
        }
      }
    } catch {
      // Non-fatal: Broadcast already delivered live edits and album_pages mirrors state
    } finally {
      isPersisting = false;
      if (bufferedDeltas.length > 0 && !disposed) {
        void flushPendingUpdates();
      }
    }
  };

  const schedulePersist = (update: Uint8Array) => {
    if (!options.actor) return;
    bufferedDeltas.push(update);
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
    }
    persistTimer = window.setTimeout(() => {
      void flushPendingUpdates();
    }, DB_PERSIST_BATCH_MS);
  };

  // 2. Observe Y.Text changes so remote updates trigger exact character-level delta callbacks
  const handleYTextObserve = (event: Y.YTextEvent, transaction: Y.Transaction) => {
    if (disposed) return;
    const origin = transaction.origin;
    if (
      origin === 'remote-broadcast' ||
      origin === 'postgres-snapshot' ||
      origin === 'postgres-update'
    ) {
      options.onRemoteTextChange(yText.toString(), event.delta as YTextDeltaOp[]);
    }
  };

  yText.observe(handleYTextObserve);

  // 3. Connect Supabase Realtime Broadcast channel for instant keystroke-level Yjs delta fanout
  const channel: RealtimeChannel = client.channel(`collab:${documentKey}`, {
    config: {
      broadcast: { self: false },
    },
  });

  const handleYDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (disposed) return;
    if (
      origin === 'remote-broadcast' ||
      origin === 'postgres-snapshot' ||
      origin === 'postgres-update' ||
      origin === 'fallback-seed'
    ) {
      return;
    }

    // Broadcast incremental binary Yjs update immediately (0ms debounce)
    void channel.send({
      type: 'broadcast',
      event: 'yjs-update',
      payload: {
        updateB64: uint8ToBase64(update),
      },
    });

    // Batch incremental binary delta into PostgreSQL asynchronously
    schedulePersist(update);
  };

  doc.on('update', handleYDocUpdate);

  channel
    .on('broadcast', { event: 'yjs-update' }, ({ payload }) => {
      if (disposed) return;
      if (payload && typeof payload.updateB64 === 'string') {
        try {
          const delta = base64ToUint8(payload.updateB64);
          Y.applyUpdate(doc, delta, 'remote-broadcast');
        } catch {
          // Ignore malformed broadcast payload
        }
      }
    })
    .on('broadcast', { event: 'yjs-sync-step1' }, ({ payload }) => {
      if (disposed) return;
      if (payload && typeof payload.stateVectorB64 === 'string') {
        try {
          const remoteVector = base64ToUint8(payload.stateVectorB64);
          const diff = Y.encodeStateAsUpdate(doc, remoteVector);
          if (diff.length > 2) {
            void channel.send({
              type: 'broadcast',
              event: 'yjs-update',
              payload: { updateB64: uint8ToBase64(diff) },
            });
          }
          if (payload.requestReply) {
            const localVector = Y.encodeStateVector(doc);
            void channel.send({
              type: 'broadcast',
              event: 'yjs-sync-step1',
              payload: {
                stateVectorB64: uint8ToBase64(localVector),
                requestReply: false,
              },
            });
          }
        } catch {
          // Ignore malformed sync vector
        }
      }
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED' && !disposed) {
        const sv = Y.encodeStateVector(doc);
        void channel.send({
          type: 'broadcast',
          event: 'yjs-sync-step1',
          payload: {
            stateVectorB64: uint8ToBase64(sv),
            requestReply: true,
          },
        });
      }
    });

  return {
    doc,
    text: yText,
    documentKey,
    getText: () => yText.toString(),
    applyLocalText: (nextText: string) => {
      if (disposed) return;
      applyTextDiffToYText(doc, yText, nextText);
    },
    flushPendingUpdates,
    disconnect: async () => {
      if (disposed) return;
      disposed = true;
      await flushPendingUpdates();
      yText.unobserve(handleYTextObserve);
      doc.off('update', handleYDocUpdate);
      await client.removeChannel(channel);
      doc.destroy();
    },
  };
}

/**
 * Synchronize a single page's text to its Yjs collaborative document & Supabase
 * when that page is not currently mounted in an active spread session (e.g. multi-page reflow).
 */
export async function syncCollaborativePageText(
  pageIndex: number,
  nextText: string,
  actor: ActorInfo
): Promise<void> {
  if (!isSupabaseConfigured) return;

  const session = await openCollaborativePageSession({
    pageIndex,
    actor,
    fallbackText: nextText,
    onRemoteTextChange: () => {
      // One-shot sync does not need live remote delta callbacks
    },
  });

  try {
    if (session.getText() !== nextText) {
      session.applyLocalText(nextText);
      await session.flushPendingUpdates();
    }
  } finally {
    await session.disconnect();
  }
}

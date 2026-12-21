import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Copy,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  Snowflake,
  Volume2,
  X,
} from 'lucide-react';
import {
  SUPABASE_BOOTSTRAP_SQL,
  SUPABASE_GUEST_ACCESS_MIGRATION_SQL,
} from './utils/supabaseSetupSql';
import { compressImageFile } from './utils/imageCompression';
import { startJingleBells, stopJingleBells } from './utils/jingleBellsAudio';
import { isSupabaseConfigured } from './lib/supabase';
import { getOrCreateGuestActor } from './services/guestActor';
import {
  INITIAL_ALBUM_PHOTOS,
  MAX_PHOTOS_PER_PAGE,
  type AlbumPhoto,
} from './data/albumPhotos';
import {
  MAX_SPREADS,
  clearSharedPresence,
  createSharedPhoto,
  deleteSharedPhoto,
  expandSharedSpreadCount,
  isPermissionDeniedError,
  moveSharedPhoto,
  resetSharedAlbum,
  saveSharedPageText,
  subscribeSharedAlbum,
  upsertSharedPresence,
  type ActorInfo,
  type AlbumPresence,
} from './services/sharedAlbumService';
import { BackgroundLayer } from './components/BackgroundLayer';
import { WebFrameDecor } from './components/WebFrameDecor';
import { SnowfallOverlay } from './components/SnowfallOverlay';
import { PhotobookSpread } from './components/PhotobookSpread';
import type { CursorUpdatePayload, RemoteTextDelta } from './components/PageEditableText';
import {
  openCollaborativePageSession,
  syncCollaborativePageText,
  type CollaborativeSyncSession,
} from './services/collaborativeDocService';
import {
  reflowPages,
  snapToGraphemeBoundary,
  type PageMeasureMetrics,
  type PageUpdate,
} from './utils/pagePagination';
import { ZoomAlbumModal } from './components/ZoomAlbumModal';
import { GuideModal } from './components/GuideModal';
import { DevInspectorModal } from './components/DevInspectorModal';
import { RotateDeviceOverlay } from './components/RotateDeviceOverlay';
import { LegalPage, type LegalPageType } from './components/LegalPage';

type AppRoute = 'home' | LegalPageType;

function resolveAppRoute(): LegalPageType | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (
    path === '/privacy' ||
    path === '/privacy-policy' ||
    path === '/privacy.html' ||
    hash === 'privacy' ||
    hash === 'privacy-policy'
  ) {
    return 'privacy';
  }
  if (
    path === '/terms' ||
    path === '/terms-of-service' ||
    path === '/terms.html' ||
    hash === 'terms' ||
    hash === 'terms-of-service'
  ) {
    return 'terms';
  }
  return null;
}

const GUIDE_SEEN_STORAGE_KEY = 'ky_uc_giang_sinh_guide_seen_v1';
const TEXT_SNAPSHOT_DEBOUNCE_MS = 1000;
const PRESENCE_THROTTLE_MS = 350;
const PRESENCE_STALE_MS = 25000;
const PRESENCE_HEARTBEAT_MS = 12000;
const MAX_UPLOAD_FILE_BYTES = 15 * 1024 * 1024;
const MAX_UPLOAD_BATCH_COUNT = 24;

const QUADRANT_SLOTS = [
  { posX: 7, posY: 6 },
  { posX: 43, posY: 46 },
];

function createPhotoId(index: number): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `photo-${Date.now()}-${index}-${randomPart}`;
}

function getBestSlotForPage(existingPositions: Array<{ posX: number; posY: number }>) {
  return QUADRANT_SLOTS.reduce(
    (best, slot) => {
      const minDist = existingPositions.reduce((d, p) => {
        const dist = Math.hypot(p.posX - slot.posX, p.posY - slot.posY);
        return Math.min(d, dist);
      }, Number.POSITIVE_INFINITY);
      return minDist > best.dist ? { slot, dist: minDist } : best;
    },
    { slot: QUADRANT_SLOTS[0], dist: -1 }
  ).slot;
}

export default function App() {
  const [legalRoute, setLegalRoute] = useState<LegalPageType | null>(() => resolveAppRoute());

  useEffect(() => {
    const syncRoute = () => setLegalRoute(resolveAppRoute());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigateToRoute = useCallback((route: AppRoute) => {
    const nextPath = route === 'home' ? '/' : `/${route}`;
    try {
      if (window.location.pathname !== nextPath || window.location.hash) {
        window.history.pushState({}, '', nextPath);
      }
    } catch {
      window.location.hash = route === 'home' ? '' : `#/${route}`;
    }
    setLegalRoute(route === 'home' ? null : route);
  }, []);

  if (legalRoute) {
    return (
      <LegalPage
        type={legalRoute}
        onBack={() => navigateToRoute('home')}
        onNavigate={(next) => navigateToRoute(next)}
      />
    );
  }

  return <PhotobookApp onNavigateLegal={(next) => navigateToRoute(next)} />;
}

function PhotobookApp({ onNavigateLegal }: { onNavigateLegal: (route: LegalPageType) => void }) {
  const [actionError, setActionError] = useState('');
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [schemaBannerDismissed, setSchemaBannerDismissed] = useState(false);
  const [migration005Missing, setMigration005Missing] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);
  const [subscriptionEpoch, setSubscriptionEpoch] = useState(0);

  const [albumMeta, setAlbumMeta] = useState<{
    exists: boolean;
    initialized: boolean;
    spreadCount: number;
  }>({
    exists: false,
    initialized: false,
    spreadCount: 2,
  });
  const [remotePhotos, setRemotePhotos] = useState<AlbumPhoto[]>([]);
  const [optimisticPhotoMoves, setOptimisticPhotoMoves] = useState<
    Record<string, { pageIndex: number; posX: number; posY: number; seq: number; confirmed: boolean }>
  >({});
  const [remotePageTexts, setRemotePageTexts] = useState<Record<number, string>>({});
  const [collabTexts, setCollabTexts] = useState<Record<number, string>>({});
  const [collabRemoteDeltas, setCollabRemoteDeltas] = useState<Record<number, RemoteTextDelta>>({});
  const [draftPageTexts, setDraftPageTexts] = useState<Record<number, string>>({});
  const [remotePresencesRaw, setRemotePresencesRaw] = useState<AlbumPresence[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [localMinSpreads, setLocalMinSpreads] = useState<number>(2);

  const [spreadIndex, setSpreadIndex] = useState(0);
  const [pendingTextFocus, setPendingTextFocus] = useState<{
    pageIndex: number;
    caretOffset: number;
  } | null>(null);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [snowEnabled, setSnowEnabled] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [isResetting, setIsResetting] = useState(false);
  const [isDevModalOpen, setIsDevModalOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(GUIDE_SEEN_STORAGE_KEY) !== 'true';
    } catch {
      return true;
    }
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textTimersRef = useRef<Record<number, number>>({});
  const dirtyActivityPagesRef = useRef<Set<number>>(new Set());
  const draftPageTextsRef = useRef<Record<number, string>>({});
  draftPageTextsRef.current = draftPageTexts;

  const remotePageTextsRef = useRef<Record<number, string>>({});
  remotePageTextsRef.current = remotePageTexts;

  const latestPageTextsRef = useRef<Record<number, string>>({});

  const collabSessionsRef = useRef<Record<number, CollaborativeSyncSession>>({});
  const deltaSeqRef = useRef<number>(0);
  const moveSeqRef = useRef<number>(0);
  const optimisticPhotoMovesRef = useRef(optimisticPhotoMoves);
  optimisticPhotoMovesRef.current = optimisticPhotoMoves;
  const remotePhotosRef = useRef(remotePhotos);
  remotePhotosRef.current = remotePhotos;

  const activeFocusRef = useRef<{
    pageIndex: number;
    cursor: CursorUpdatePayload;
  } | null>(null);
  const presenceTimerRef = useRef<number | null>(null);
  const lastPresenceSentAtRef = useRef<number>(0);

  const guestActor = useMemo<ActorInfo>(() => getOrCreateGuestActor(), []);
  const actorInfoRef = useRef<ActorInfo>(guestActor);
  actorInfoRef.current = guestActor;

  const reportWriteError = useCallback((err: unknown, fallbackMessage: string) => {
    if (isPermissionDeniedError(err)) {
      setMigration005Missing(true);
      setActionError(
        'Supabase chưa mở quyền chỉnh sửa công khai cho khách (Migration 005). Hãy sao chép SQL và chạy trong Supabase SQL Editor rồi bấm Kiểm tra lại.'
      );
      return;
    }
    if (err instanceof Error && err.message.trim().length > 0 && !err.message.includes('PERMISSION_DENIED')) {
      setActionError(err.message);
      return;
    }
    setActionError(fallbackMessage);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeSharedAlbum({
      onMetaUpdate: (meta) => {
        setAlbumMeta(meta);
        setLocalMinSpreads((prev) => Math.max(meta.spreadCount, prev === 2 ? 2 : prev));
      },
      onPhotosUpdate: (nextPhotos) => {
        setRemotePhotos(nextPhotos);
        if (nextPhotos.length > 0 && Object.keys(optimisticPhotoMovesRef.current).length > 0) {
          setOptimisticPhotoMoves((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const [id, entry] of Object.entries(prev)) {
              if (!entry.confirmed) continue;
              const match = nextPhotos.find((p) => p.id === id);
              if (
                match &&
                match.pageIndex === entry.pageIndex &&
                Math.abs(match.posX - entry.posX) < 0.2 &&
                Math.abs(match.posY - entry.posY) < 0.2
              ) {
                delete next[id];
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }
      },
      onPageTextsUpdate: (nextTexts) => {
        setRemotePageTexts(nextTexts);
      },
      onPresenceUpdate: (presences) => {
        setRemotePresencesRaw(presences);
        setNowMs(Date.now());
      },
      onSchemaMissing: (missing) => {
        setSchemaMissing(missing);
        if (!missing) {
          setSchemaBannerDismissed(false);
          setActionError((prev) =>
            prev.includes('Supabase chưa chạy SQL') ? '' : prev
          );
        }
      },
      onError: (err) => {
        setActionError(
          err.message.includes('NETWORK_ERROR')
            ? 'Không thể kết nối tới máy chủ Supabase. Đang hiển thị bộ ảnh mẫu.'
            : 'Không thể đồng bộ dữ liệu từ Supabase lúc này. Vui lòng thử kiểm tra lại kết nối.'
        );
      },
    });

    return () => unsubscribe();
  }, [subscriptionEpoch]);

  // Real-time Yjs + Supabase Realtime Broadcast sessions for the 2 visible spread pages
  useEffect(() => {
    if (!isSupabaseConfigured || schemaMissing) return;

    const leftIdx = spreadIndex * 2;
    const rightIdx = spreadIndex * 2 + 1;
    const pageIndices = [leftIdx, rightIdx];
    let disposed = false;
    const localSessions: CollaborativeSyncSession[] = [];

    const connectPage = async (pageIdx: number) => {
      try {
        const session = await openCollaborativePageSession({
          pageIndex: pageIdx,
          actor: guestActor,
          fallbackText: remotePageTextsRef.current[pageIdx] ?? '',
          onHydrated: (hydratedText, hasDurableContent) => {
            if (disposed) return;
            // Preserve newer unsaved local drafts (e.g., text just pushed onto this page by overflow)
            if (pageIdx in draftPageTextsRef.current) return;
            if (hasDurableContent || hydratedText.length > 0) {
              setCollabTexts((prev) => ({ ...prev, [pageIdx]: hydratedText }));
            }
          },
          onRemoteTextChange: (nextText, delta) => {
            if (disposed) return;
            deltaSeqRef.current += 1;
            const seq = deltaSeqRef.current;
            setCollabTexts((prev) => ({ ...prev, [pageIdx]: nextText }));
            setCollabRemoteDeltas((prev) => ({
              ...prev,
              [pageIdx]: { seq, delta },
            }));
            setDraftPageTexts((prev) => {
              if (!(pageIdx in prev)) return prev;
              const next = { ...prev };
              delete next[pageIdx];
              return next;
            });
          },
        });

        if (disposed) {
          await session.disconnect();
          return;
        }

        collabSessionsRef.current[pageIdx] = session;
        localSessions.push(session);

        // If a local reflow pushed newer draft text onto this page before the session opened,
        // push that draft into Yjs immediately so it is never lost or overwritten.
        const pendingDraft = draftPageTextsRef.current[pageIdx];
        if (pendingDraft !== undefined && session.getText() !== pendingDraft) {
          session.applyLocalText(pendingDraft);
          setCollabTexts((prev) => ({ ...prev, [pageIdx]: session.getText() }));
        }
      } catch {
        // Non-fatal: falls back to standard album_pages snapshot sync
      }
    };

    pageIndices.forEach((idx) => {
      void connectPage(idx);
    });

    return () => {
      disposed = true;
      pageIndices.forEach((idx) => {
        if (collabSessionsRef.current[idx]) {
          delete collabSessionsRef.current[idx];
        }
      });
      localSessions.forEach((s) => {
        void s.disconnect();
      });
    };
  }, [spreadIndex, guestActor, schemaMissing, subscriptionEpoch]);

  // Expire stale remote cursors smoothly without idle Firestore reads
  useEffect(() => {
    if (remotePresencesRaw.length === 0) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => window.clearInterval(interval);
  }, [remotePresencesRaw.length]);

  // Keep presence alive while user stays focused in a page editor, and clean up on unload
  useEffect(() => {
    const heartbeat = window.setInterval(() => {
      const currentActor = actorInfoRef.current;
      const active = activeFocusRef.current;
      if (!active) return;
      void upsertSharedPresence(currentActor, {
        pageIndex: active.pageIndex,
        isEditingText: true,
        ...active.cursor,
      });
    }, PRESENCE_HEARTBEAT_MS);

    const handlePageHide = () => {
      void clearSharedPresence();
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  useEffect(() => {
    const timers = textTimersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearTimeout(id));
      if (presenceTimerRef.current !== null) {
        window.clearTimeout(presenceTimerRef.current);
      }
      stopJingleBells();
    };
  }, []);

  const activePresences = useMemo(() => {
    return remotePresencesRaw.filter(
      (p) => p.isEditingText && nowMs - p.updatedAtMs < PRESENCE_STALE_MS
    );
  }, [remotePresencesRaw, nowMs]);

  const activeRemotePresences = useMemo(() => {
    return activePresences.filter((p) => p.uid !== guestActor.uid);
  }, [activePresences, guestActor.uid]);

  const photos = useMemo(() => {
    const base =
      albumMeta.exists || albumMeta.initialized ? remotePhotos : INITIAL_ALBUM_PHOTOS;
    const overrideIds = Object.keys(optimisticPhotoMoves);
    if (overrideIds.length === 0) return base;
    return base.map((p) => {
      const moved = optimisticPhotoMoves[p.id];
      return moved
        ? { ...p, pageIndex: moved.pageIndex, posX: moved.posX, posY: moved.posY }
        : p;
    });
  }, [albumMeta.exists, albumMeta.initialized, remotePhotos, optimisticPhotoMoves]);

  const pageTexts = useMemo(() => {
    return { ...remotePageTexts, ...collabTexts, ...draftPageTexts };
  }, [remotePageTexts, collabTexts, draftPageTexts]);
  latestPageTextsRef.current = pageTexts;

  const totalSpreads = useMemo(() => {
    const maxPhotoPage = photos.reduce((max, item) => Math.max(max, item.pageIndex), 0);
    const maxTextPage = Object.entries(pageTexts).reduce((max, [k, v]) => {
      if (v.trim().length === 0) return max;
      const n = Number(k);
      return Number.isNaN(n) ? max : Math.max(max, n);
    }, 0);
    return Math.min(
      MAX_SPREADS,
      Math.max(
        albumMeta.spreadCount,
        localMinSpreads,
        Math.ceil((Math.max(maxPhotoPage, maxTextPage) + 1) / 2),
        2
      )
    );
  }, [photos, pageTexts, albumMeta.spreadCount, localMinSpreads]);

  const selectedIndex = useMemo(() => {
    if (!selectedPhotoId) return -1;
    return photos.findIndex((p) => p.id === selectedPhotoId);
  }, [photos, selectedPhotoId]);

  const selectedPhoto = selectedIndex >= 0 ? photos[selectedIndex] : null;

  const flushPageText = useCallback(
    async (pageIndex: number, overrideText?: string, recordActivity = false) => {
      const existingTimer = textTimersRef.current[pageIndex];
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        delete textTimersRef.current[pageIndex];
      }

      const currentActor = actorInfoRef.current;
      const ySession = collabSessionsRef.current[pageIndex];
      if (recordActivity && ySession) {
        await ySession.flushPendingUpdates();
      }

      const textToSave =
        overrideText !== undefined
          ? overrideText
          : ySession
          ? ySession.getText()
          : draftPageTextsRef.current[pageIndex];
      const remoteText = remotePageTextsRef.current[pageIndex] ?? '';
      const resolvedText = textToSave !== undefined ? textToSave : remoteText;

      const hasDirtyActivity = dirtyActivityPagesRef.current.has(pageIndex);
      const isNoOpText = resolvedText === remoteText;

      if (isNoOpText && !(recordActivity && hasDirtyActivity)) {
        if (pageIndex in draftPageTextsRef.current) {
          setDraftPageTexts((prev) => {
            if (!(pageIndex in prev)) return prev;
            const next = { ...prev };
            delete next[pageIndex];
            return next;
          });
        }
        return;
      }

      const shouldLogNow = recordActivity && hasDirtyActivity;
      if (shouldLogNow) {
        dirtyActivityPagesRef.current.delete(pageIndex);
      }

      try {
        await saveSharedPageText(pageIndex, resolvedText, currentActor, {
          recordActivity: shouldLogNow,
        });
        remotePageTextsRef.current = {
          ...remotePageTextsRef.current,
          [pageIndex]: resolvedText,
        };
        setRemotePageTexts((prev) =>
          prev[pageIndex] === resolvedText ? prev : { ...prev, [pageIndex]: resolvedText }
        );
        setDraftPageTexts((prev) => {
          if (prev[pageIndex] !== resolvedText) return prev;
          const next = { ...prev };
          delete next[pageIndex];
          return next;
        });
      } catch (err) {
        reportWriteError(
          err,
          'Không thể đồng bộ nội dung trang. Vui lòng kiểm tra kết nối và thử lại.'
        );
      }
    },
    [reportWriteError]
  );

  const flushCurrentSpreadDrafts = useCallback(() => {
    const leftIdx = spreadIndex * 2;
    const rightIdx = spreadIndex * 2 + 1;
    if (leftIdx in draftPageTextsRef.current || dirtyActivityPagesRef.current.has(leftIdx)) {
      void flushPageText(leftIdx, undefined, true);
    }
    if (rightIdx in draftPageTextsRef.current || dirtyActivityPagesRef.current.has(rightIdx)) {
      void flushPageText(rightIdx, undefined, true);
    }
  }, [spreadIndex, flushPageText]);

  const handleCursorChange = useCallback(
    (pageIndex: number, focused: boolean, cursor?: CursorUpdatePayload) => {
      if (!focused) {
        if (presenceTimerRef.current !== null) {
          window.clearTimeout(presenceTimerRef.current);
          presenceTimerRef.current = null;
        }
        if (activeFocusRef.current?.pageIndex === pageIndex) {
          activeFocusRef.current = null;
        }
        void clearSharedPresence();
        return;
      }

      const nextCursor: CursorUpdatePayload = cursor ??
        activeFocusRef.current?.cursor ?? {
          cursorOffset: 0,
          selectionEndOffset: 0,
          activeParagraphStart: 0,
          activeParagraphEnd: 0,
        };

      activeFocusRef.current = { pageIndex, cursor: nextCursor };

      const sendNow = () => {
        const latestActor = actorInfoRef.current;
        const latestFocus = activeFocusRef.current;
        if (!latestFocus) return;
        lastPresenceSentAtRef.current = Date.now();
        void upsertSharedPresence(latestActor, {
          pageIndex: latestFocus.pageIndex,
          isEditingText: true,
          ...latestFocus.cursor,
        });
      };

      const elapsed = Date.now() - lastPresenceSentAtRef.current;
      if (elapsed >= PRESENCE_THROTTLE_MS) {
        if (presenceTimerRef.current !== null) {
          window.clearTimeout(presenceTimerRef.current);
          presenceTimerRef.current = null;
        }
        sendNow();
      } else {
        if (presenceTimerRef.current !== null) {
          window.clearTimeout(presenceTimerRef.current);
        }
        presenceTimerRef.current = window.setTimeout(() => {
          presenceTimerRef.current = null;
          sendNow();
        }, PRESENCE_THROTTLE_MS - elapsed);
      }
    },
    []
  );

  const handlePrevPhoto = () => {
    if (photos.length === 0 || selectedIndex < 0) return;
    const prevIdx = (selectedIndex - 1 + photos.length) % photos.length;
    setSelectedPhotoId(photos[prevIdx].id);
  };

  const handleNextPhoto = () => {
    if (photos.length === 0 || selectedIndex < 0) return;
    const nextIdx = (selectedIndex + 1) % photos.length;
    setSelectedPhotoId(photos[nextIdx].id);
  };

  const handleMovePhoto = async (
    photoId: string,
    targetPageIndex: number,
    posX: number,
    posY: number
  ) => {
    const target = photos.find((p) => p.id === photoId);
    if (!target) return;

    if (target.pageIndex !== targetPageIndex) {
      const destCount = photos.filter((p) => p.pageIndex === targetPageIndex).length;
      if (destCount >= MAX_PHOTOS_PER_PAGE) {
        setActionError(
          `Trang ${targetPageIndex + 1} đã đủ tối đa ${MAX_PHOTOS_PER_PAGE} ảnh. Vui lòng chọn trang khác.`
        );
        return;
      }
    }

    setActionError('');
    moveSeqRef.current += 1;
    const seq = moveSeqRef.current;

    setOptimisticPhotoMoves((prev) => ({
      ...prev,
      [photoId]: { pageIndex: targetPageIndex, posX, posY, seq, confirmed: false },
    }));

    try {
      await moveSharedPhoto(
        photoId,
        target.title ?? 'Ảnh kỷ niệm',
        targetPageIndex,
        posX,
        posY,
        guestActor
      );

      if (optimisticPhotoMovesRef.current[photoId]?.seq === seq) {
        const hasRemoteRow = remotePhotosRef.current.some((p) => p.id === photoId);
        if (hasRemoteRow) {
          setRemotePhotos((prev) =>
            prev.map((p) =>
              p.id === photoId ? { ...p, pageIndex: targetPageIndex, posX, posY } : p
            )
          );
          setOptimisticPhotoMoves((prev) => {
            if (prev[photoId]?.seq !== seq) return prev;
            const next = { ...prev };
            delete next[photoId];
            return next;
          });
        } else {
          setOptimisticPhotoMoves((prev) => {
            if (prev[photoId]?.seq !== seq) return prev;
            return {
              ...prev,
              [photoId]: { ...prev[photoId], confirmed: true },
            };
          });
        }
      }
    } catch (err) {
      if (optimisticPhotoMovesRef.current[photoId]?.seq === seq) {
        setOptimisticPhotoMoves((prev) => {
          if (prev[photoId]?.seq !== seq) return prev;
          const next = { ...prev };
          delete next[photoId];
          return next;
        });
      }
      reportWriteError(err, 'Không thể cập nhật vị trí ảnh. Vui lòng thử lại.');
    }
  };

  const handleTriggerFileUpload = () => {
    if (uploadProgress) return;
    if (!isSupabaseConfigured) {
      setActionError(
        'Chưa cấu hình biến môi trường Supabase (VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY).'
      );
      return;
    }
    setActionError('');
    fileInputRef.current?.click();
  };

  const handleFilesSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (rawFiles.length === 0 || uploadProgress) return;

    setActionError('');

    if (rawFiles.length > MAX_UPLOAD_BATCH_COUNT) {
      setActionError(`Mỗi lần chỉ nên tải lên tối đa ${MAX_UPLOAD_BATCH_COUNT} ảnh.`);
      return;
    }

    const validFiles: File[] = [];
    let skippedCount = 0;

    for (const file of rawFiles) {
      if (!file.type.startsWith('image/') || file.size > MAX_UPLOAD_FILE_BYTES) {
        skippedCount += 1;
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) {
      setActionError(
        'Không có tệp ảnh hợp lệ (chỉ nhận định dạng ảnh, tối đa 15MB mỗi tệp gốc).'
      );
      return;
    }

    // Track current positions per page so multiple uploads auto-overflow beyond 4 photos/page
    const maxPages = MAX_SPREADS * 2;
    const positionsByPage = new Map<number, Array<{ posX: number; posY: number }>>();
    for (const item of photos) {
      const list = positionsByPage.get(item.pageIndex) ?? [];
      list.push({ posX: item.posX, posY: item.posY });
      positionsByPage.set(item.pageIndex, list);
    }

    const startPage = spreadIndex * 2;
    const assignments: Array<{ file: File; pageIndex: number; posX: number; posY: number }> = [];
    let cursorPage = startPage;
    let droppedForCapacity = 0;

    for (const file of validFiles) {
      while (
        cursorPage < maxPages &&
        (positionsByPage.get(cursorPage)?.length ?? 0) >= MAX_PHOTOS_PER_PAGE
      ) {
        cursorPage += 1;
      }
      if (cursorPage >= maxPages) {
        droppedForCapacity += 1;
        continue;
      }
      const existing = positionsByPage.get(cursorPage) ?? [];
      const slot = getBestSlotForPage(existing);
      existing.push(slot);
      positionsByPage.set(cursorPage, existing);
      assignments.push({ file, pageIndex: cursorPage, posX: slot.posX, posY: slot.posY });
    }

    if (assignments.length === 0) {
      setActionError(`Tất cả ${maxPages} trang đều đã đủ tối đa ${MAX_PHOTOS_PER_PAGE} ảnh.`);
      return;
    }

    const maxTargetPage = assignments.reduce((max, item) => Math.max(max, item.pageIndex), 0);
    const requiredSpreadCount = Math.min(
      MAX_SPREADS,
      Math.max(2, Math.floor(maxTargetPage / 2) + 1)
    );
    const firstUploadedSpread = Math.floor(assignments[0].pageIndex / 2);

    setUploadProgress({ current: 0, total: assignments.length });
    let uploadedCount = 0;
    let failedCount = 0;
    let permissionBlocked = false;

    try {
      if (requiredSpreadCount > albumMeta.spreadCount) {
        setLocalMinSpreads((prev) => Math.max(prev, requiredSpreadCount));
        await expandSharedSpreadCount(requiredSpreadCount, guestActor);
      }

      for (let i = 0; i < assignments.length; i += 1) {
        const task = assignments[i];
        setUploadProgress({ current: i + 1, total: assignments.length });
        try {
          const compressedDataUrl = await compressImageFile(task.file);
          const tiltDeg = Number((((i * 7 + task.pageIndex * 3) % 7) - 3) * 0.7);
          const newPhoto: AlbumPhoto = {
            id: createPhotoId(i),
            title: '',
            category: 'gathering',
            categoryLabel: 'Khoảnh khắc',
            dateLabel: '',
            location: '',
            imageUrl: compressedDataUrl,
            wishHeading: '',
            wishMessage: '',
            sender: '',
            tiltDeg: Number(tiltDeg.toFixed(1)),
            pageIndex: task.pageIndex,
            posX: task.posX,
            posY: task.posY,
            isCustom: true,
            authorUid: guestActor.uid,
            authorName: guestActor.displayName,
          };
          await createSharedPhoto(newPhoto, guestActor);
          uploadedCount += 1;
        } catch (err) {
          failedCount += 1;
          if (isPermissionDeniedError(err)) {
            permissionBlocked = true;
            setMigration005Missing(true);
            break;
          }
        }
      }

      if (uploadedCount > 0) {
        setSpreadIndex(firstUploadedSpread);
      }

      if (permissionBlocked) {
        setActionError(
          'Supabase chưa mở quyền tải ảnh công khai cho khách (Migration 005). Hãy sao chép SQL và chạy trong Supabase SQL Editor rồi bấm Kiểm tra lại.'
        );
      } else {
        const warnings: string[] = [];
        if (skippedCount > 0) warnings.push(`${skippedCount} tệp không hợp lệ/quá 15MB`);
        if (droppedForCapacity > 0) warnings.push(`${droppedForCapacity} ảnh vượt giới hạn trang`);
        if (failedCount > 0) warnings.push(`${failedCount} ảnh tải lên bị lỗi`);
        if (warnings.length > 0) {
          setActionError(
            uploadedCount > 0
              ? `Đã thêm ${uploadedCount} ảnh (bỏ qua: ${warnings.join(', ')}).`
              : `Không thể tải ảnh lên (${warnings.join(', ')}).`
          );
        }
      }
    } catch (err) {
      reportWriteError(err, 'Không thể mở rộng trang album để thêm ảnh. Vui lòng thử lại.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handlePrevSpread = () => {
    flushCurrentSpreadDrafts();
    setSpreadIndex((prev) => Math.max(0, prev - 1));
  };

  const handleNextSpread = () => {
    if (spreadIndex >= MAX_SPREADS - 1) return;
    const next = spreadIndex + 1;

    flushCurrentSpreadDrafts();
    setSpreadIndex(next);

    if (next + 1 > albumMeta.spreadCount) {
      const nextCount = Math.min(MAX_SPREADS, next + 1);
      setLocalMinSpreads((prev) => Math.max(prev, nextCount));
      void expandSharedSpreadCount(nextCount, guestActor).catch((err) => {
        reportWriteError(err, 'Không thể mở rộng thêm trang trên máy chủ.');
      });
    }
  };

  const handleChangePageText = (pageIndex: number, text: string) => {
    setActionError('');
    dirtyActivityPagesRef.current.add(pageIndex);

    const session = collabSessionsRef.current[pageIndex];
    if (session) {
      session.applyLocalText(text);
      const mergedText = session.getText();
      setCollabTexts((prev) => ({ ...prev, [pageIndex]: mergedText }));
      if (pageIndex in draftPageTextsRef.current) {
        setDraftPageTexts((prev) => {
          if (!(pageIndex in prev)) return prev;
          const next = { ...prev };
          delete next[pageIndex];
          return next;
        });
      }
    } else {
      setDraftPageTexts((prev) => ({ ...prev, [pageIndex]: text }));
    }

    const prevTimer = textTimersRef.current[pageIndex];
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }
    textTimersRef.current[pageIndex] = window.setTimeout(() => {
      void flushPageText(pageIndex, undefined, false);
    }, TEXT_SNAPSHOT_DEBOUNCE_MS);
  };

  const applyReflowUpdates = useCallback(
    (updates: PageUpdate[]) => {
      if (updates.length === 0) return;

      const sorted = [...updates].sort((a, b) => a.pageIndex - b.pageIndex);
      const nextLatest = { ...latestPageTextsRef.current };
      let maxAffectedPage = 0;

      for (const { pageIndex, text } of sorted) {
        if (text.length > 0) {
          nextLatest[pageIndex] = text;
        } else {
          delete nextLatest[pageIndex];
        }
        if (text.length > 0) {
          maxAffectedPage = Math.max(maxAffectedPage, pageIndex);
        }
      }
      latestPageTextsRef.current = nextLatest;

      const requiredSpreadCount = Math.min(
        MAX_SPREADS,
        Math.max(2, Math.floor(maxAffectedPage / 2) + 1)
      );
      if (requiredSpreadCount > albumMeta.spreadCount) {
        setLocalMinSpreads((prev) => Math.max(prev, requiredSpreadCount));
        void expandSharedSpreadCount(requiredSpreadCount, guestActor).catch((err) => {
          reportWriteError(err, 'Không thể mở rộng thêm trang để chuyển văn bản.');
        });
      }

      for (const { pageIndex, text } of sorted) {
        dirtyActivityPagesRef.current.add(pageIndex);
        const session = collabSessionsRef.current[pageIndex];

        if (session) {
          session.applyLocalText(text);
          const mergedText = session.getText();
          setCollabTexts((prev) => ({ ...prev, [pageIndex]: mergedText }));
          if (pageIndex in draftPageTextsRef.current) {
            setDraftPageTexts((prev) => {
              if (!(pageIndex in prev)) return prev;
              const next = { ...prev };
              delete next[pageIndex];
              return next;
            });
          }
          void flushPageText(pageIndex, mergedText, true);
        } else {
          draftPageTextsRef.current = {
            ...draftPageTextsRef.current,
            [pageIndex]: text,
          };
          setDraftPageTexts((prev) => ({ ...prev, [pageIndex]: text }));
          void syncCollaborativePageText(pageIndex, text, guestActor)
            .catch(() => {
              // Non-fatal: album_pages persistence below still preserves the text
            })
            .finally(() => {
              void flushPageText(pageIndex, text, true);
            });
        }
      }
    },
    [albumMeta.spreadCount, flushPageText, guestActor, reportWriteError]
  );

  const handleReflowPageText = (
    pageIndex: number,
    nextText: string,
    caretOffset: number,
    metrics: PageMeasureMetrics,
    maxHeight: number
  ): { movedToOtherPage?: boolean } => {
    setActionError('');
    const maxPages = MAX_SPREADS * 2;
    const workingPages: Record<number, string> = {
      ...latestPageTextsRef.current,
      [pageIndex]: nextText,
    };

    const result = reflowPages(workingPages, pageIndex, maxHeight, metrics, {
      maxPages,
      caretPageIndex: pageIndex,
      caretOffset,
    });

    if (result.reachedMaxPages) {
      setActionError(`Đã đạt giới hạn tối đa ${maxPages} trang của album.`);
    }

    const otherPagesChanged = result.updates.some((u) => u.pageIndex !== pageIndex);
    const currentPageChangedByReflow =
      result.updates.some((u) => u.pageIndex === pageIndex && u.text !== nextText);

    if (!otherPagesChanged && !currentPageChangedByReflow && result.caretPageIndex === pageIndex) {
      handleChangePageText(pageIndex, nextText);
      return { movedToOtherPage: false };
    }

    // Apply pageIndex's raw edit into updates if it wasn't included (e.g. nextText differed from previous)
    const prevCurrent = latestPageTextsRef.current[pageIndex] ?? '';
    const hasCurrentUpdate = result.updates.some((u) => u.pageIndex === pageIndex);
    const finalUpdates =
      !hasCurrentUpdate && nextText !== prevCurrent
        ? [{ pageIndex, text: nextText }, ...result.updates]
        : result.updates;

    applyReflowUpdates(finalUpdates);

    if (result.caretPageIndex !== pageIndex) {
      const targetSpread = Math.floor(result.caretPageIndex / 2);
      if (targetSpread !== spreadIndex) {
        setSpreadIndex(targetSpread);
      }
      setPendingTextFocus({
        pageIndex: result.caretPageIndex,
        caretOffset: result.caretOffset,
      });
      return { movedToOtherPage: true };
    }

    if (currentPageChangedByReflow) {
      setPendingTextFocus({
        pageIndex,
        caretOffset: result.caretOffset,
      });
    }

    return { movedToOtherPage: false };
  };

  const handleBackspaceAtPageStart = (
    pageIndex: number,
    metrics: PageMeasureMetrics | null,
    maxHeight: number
  ) => {
    if (pageIndex <= 0) return;
    const prevPage = pageIndex - 1;
    const prevText = latestPageTextsRef.current[prevPage] ?? '';
    let nextPrevText = prevText;
    let targetCaret = 0;

    if (prevText.length > 0) {
      const cutIdx = snapToGraphemeBoundary(prevText, Math.max(0, prevText.length - 1), 'backward');
      nextPrevText = prevText.slice(0, cutIdx);
      targetCaret = nextPrevText.length;
    }

    if (metrics && maxHeight > 0) {
      const workingPages: Record<number, string> = {
        ...latestPageTextsRef.current,
        [prevPage]: nextPrevText,
      };
      const result = reflowPages(workingPages, prevPage, maxHeight, metrics, {
        maxPages: MAX_SPREADS * 2,
        caretPageIndex: prevPage,
        caretOffset: targetCaret,
      });
      const prevChanged = nextPrevText !== prevText;
      const hasPrevUpdate = result.updates.some((u) => u.pageIndex === prevPage);
      const finalUpdates =
        !hasPrevUpdate && prevChanged
          ? [{ pageIndex: prevPage, text: nextPrevText }, ...result.updates]
          : result.updates;
      applyReflowUpdates(finalUpdates);

      const targetSpread = Math.floor(result.caretPageIndex / 2);
      if (targetSpread !== spreadIndex) {
        setSpreadIndex(targetSpread);
      }
      setPendingTextFocus({
        pageIndex: result.caretPageIndex,
        caretOffset: result.caretOffset,
      });
      return;
    }

    if (nextPrevText !== prevText) {
      applyReflowUpdates([{ pageIndex: prevPage, text: nextPrevText }]);
    }
    const targetSpread = Math.floor(prevPage / 2);
    if (targetSpread !== spreadIndex) {
      setSpreadIndex(targetSpread);
    }
    setPendingTextFocus({ pageIndex: prevPage, caretOffset: targetCaret });
  };

  const handleDeleteAtPageEnd = (
    pageIndex: number,
    metrics: PageMeasureMetrics | null,
    maxHeight: number
  ) => {
    const nextPage = pageIndex + 1;
    const nextText = latestPageTextsRef.current[nextPage] ?? '';
    if (nextText.length === 0) return;

    const cutIdx = snapToGraphemeBoundary(nextText, 1, 'forward');
    const trimmedNext = nextText.slice(cutIdx);
    const currentLen = (latestPageTextsRef.current[pageIndex] ?? '').length;

    if (metrics && maxHeight > 0) {
      const workingPages: Record<number, string> = {
        ...latestPageTextsRef.current,
        [nextPage]: trimmedNext,
      };
      const result = reflowPages(workingPages, pageIndex, maxHeight, metrics, {
        maxPages: MAX_SPREADS * 2,
        caretPageIndex: pageIndex,
        caretOffset: currentLen,
      });
      const hasNextUpdate = result.updates.some((u) => u.pageIndex === nextPage);
      const finalUpdates = !hasNextUpdate
        ? [...result.updates, { pageIndex: nextPage, text: trimmedNext }]
        : result.updates;
      applyReflowUpdates(finalUpdates);
      setPendingTextFocus({
        pageIndex: result.caretPageIndex,
        caretOffset: result.caretOffset,
      });
      return;
    }

    applyReflowUpdates([{ pageIndex: nextPage, text: trimmedNext }]);
  };

  const handleResizeReflow = (
    pageIndex: number,
    metrics: PageMeasureMetrics,
    maxHeight: number
  ) => {
    const currentText = latestPageTextsRef.current[pageIndex] ?? '';
    const nextText = latestPageTextsRef.current[pageIndex + 1] ?? '';
    if (currentText.length === 0 && nextText.length === 0) return;

    const result = reflowPages(latestPageTextsRef.current, pageIndex, maxHeight, metrics, {
      maxPages: MAX_SPREADS * 2,
    });
    if (result.updates.length > 0) {
      applyReflowUpdates(result.updates);
    }
  };

  const handlePageTextOverflow = (
    pageIndex: number,
    keepText: string,
    overflowText: string,
    caretInOverflowOffset: number | null
  ) => {
    const nextPageIndex = pageIndex + 1;
    const maxPages = MAX_SPREADS * 2;

    // Update refs synchronously so rapid consecutive splits never see stale text
    latestPageTextsRef.current = {
      ...latestPageTextsRef.current,
      [pageIndex]: keepText,
    };

    handleChangePageText(pageIndex, keepText);
    void flushPageText(pageIndex, keepText, true);

    if (nextPageIndex >= maxPages) {
      setActionError(`Đã đạt giới hạn tối đa ${maxPages} trang của album.`);
      return;
    }

    const existingNext = latestPageTextsRef.current[nextPageIndex] ?? '';
    let nextText = overflowText;
    if (existingNext.length > 0) {
      const separator =
        overflowText.endsWith('\n') || existingNext.startsWith('\n') || existingNext.startsWith(' ')
          ? ''
          : '\n';
      nextText = `${overflowText}${separator}${existingNext}`;
    }

    latestPageTextsRef.current = {
      ...latestPageTextsRef.current,
      [nextPageIndex]: nextText,
    };

    // Update local draft immediately so the destination page renders the text on the very first frame
    draftPageTextsRef.current = {
      ...draftPageTextsRef.current,
      [nextPageIndex]: nextText,
    };
    setDraftPageTexts((prev) => ({ ...prev, [nextPageIndex]: nextText }));

    const requiredSpreadCount = Math.min(
      MAX_SPREADS,
      Math.max(2, Math.floor(nextPageIndex / 2) + 1)
    );
    if (requiredSpreadCount > albumMeta.spreadCount) {
      setLocalMinSpreads((prev) => Math.max(prev, requiredSpreadCount));
      void expandSharedSpreadCount(requiredSpreadCount, guestActor).catch((err) => {
        reportWriteError(err, 'Không thể mở rộng thêm trang để chuyển văn bản.');
      });
    }

    handleChangePageText(nextPageIndex, nextText);
    void flushPageText(nextPageIndex, nextText, true);

    if (caretInOverflowOffset !== null) {
      const targetSpread = Math.floor(nextPageIndex / 2);
      if (targetSpread !== spreadIndex) {
        setSpreadIndex(targetSpread);
      }
      setPendingTextFocus({
        pageIndex: nextPageIndex,
        caretOffset: Math.min(Math.max(0, caretInOverflowOffset), overflowText.length),
      });
    }
  };

  const handleDeletePhoto = async (id: string) => {
    const target = photos.find((p) => p.id === id);
    setActionError('');
    try {
      await deleteSharedPhoto(
        id,
        target?.title ?? 'Ảnh kỷ niệm',
        target?.pageIndex ?? 0,
        guestActor
      );
      setSelectedPhotoId(null);
    } catch (err) {
      reportWriteError(err, 'Không thể xóa ảnh này. Vui lòng thử lại.');
      throw err;
    }
  };

  const handleResetAlbum = async () => {
    if (isResetting) return;
    setActionError('');
    setIsResetting(true);
    try {
      Object.values(textTimersRef.current).forEach((id) => window.clearTimeout(id));
      textTimersRef.current = {};
      dirtyActivityPagesRef.current.clear();
      const activeSessions = Object.values(collabSessionsRef.current);
      collabSessionsRef.current = {};
      await Promise.allSettled(activeSessions.map((s) => s.disconnect()));
      setDraftPageTexts({});
      setCollabTexts({});
      setCollabRemoteDeltas({});
      setOptimisticPhotoMoves({});
      setLocalMinSpreads(2);
      await resetSharedAlbum(guestActor);
      setSpreadIndex(0);
      setSelectedPhotoId(null);
      setSubscriptionEpoch((n) => n + 1);
    } catch (err) {
      reportWriteError(err, 'Không thể khôi phục album mặc định lúc này.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleCloseGuide = () => {
    setIsGuideOpen(false);
    try {
      window.localStorage.setItem(GUIDE_SEEN_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleSnow = () => {
    const next = !snowEnabled;
    setSnowEnabled(next);
    if (next) {
      startJingleBells();
    } else {
      stopJingleBells();
    }
  };

  return (
    <>
      <RotateDeviceOverlay />
      <SnowfallOverlay enabled={snowEnabled} />

      {/* Scrolling page with stacked background sections */}
      <div className="fixed inset-0 z-20 overflow-y-auto overflow-x-hidden overscroll-contain scroll-smooth">
        <div className="relative isolate min-h-full flex flex-col text-[#1F1A17] px-6 sm:px-10 md:px-14 py-5 sm:py-7">
          <BackgroundLayer />
          <WebFrameDecor onHiddenDevTrigger={() => setIsDevModalOpen(true)} />

          {/* Clean Single-Line Header */}
          <header className="relative z-20 mx-auto w-full max-w-6xl px-2 md:px-4 py-4 flex items-center justify-between gap-4 border-b border-[#1F1A17]/10">
            <a
              href="#top"
              className="inline-flex items-center font-serif text-xl font-semibold tracking-tight text-[#1F1A17] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] rounded"
            >
              <span>Ký Ức Giáng Sinh</span>
            </a>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={handleFilesSelected}
              />

              <button
                type="button"
                onClick={() => setIsGuideOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#8F7756]/35 bg-white/75 px-3 py-2 text-xs font-medium text-[#544639] hover:bg-white hover:text-[#1F1A17] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C]"
              >
                <HelpCircle className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />
                <span className="hidden sm:inline">Hướng dẫn</span>
              </button>

              <button
                type="button"
                onClick={handleToggleSnow}
                title={
                  snowEnabled
                    ? 'Tắt tuyết rơi và nhạc Jingle Bells'
                    : 'Bật tuyết rơi và nhạc Jingle Bells'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] ${
                  snowEnabled
                    ? 'border-[#1E4D38]/35 bg-white text-[#1E4D38] shadow-xs'
                    : 'border-[#8F7756]/35 bg-white/75 text-[#544639] hover:bg-white hover:text-[#1F1A17]'
                }`}
                aria-pressed={snowEnabled}
              >
                <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
                {snowEnabled && <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
                <span className="hidden md:inline">
                  {snowEnabled ? 'Tuyết & nhạc: Bật' : 'Tuyết & nhạc: Tắt'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleTriggerFileUpload}
                disabled={Boolean(uploadProgress)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-3.5 sm:px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-[#7F1D1D] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] cursor-pointer disabled:opacity-70"
              >
                {uploadProgress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {uploadProgress
                    ? `Đang tải ${uploadProgress.current}/${uploadProgress.total}...`
                    : 'Thêm ảnh'}
                </span>
              </button>
            </div>
          </header>

          {/* Non-blocking Action / Schema / Migration Prompt Bar */}
          {(actionError ||
            migration005Missing ||
            (schemaMissing && !schemaBannerDismissed)) && (
            <div className="relative z-20 mx-auto mt-3 w-full max-w-4xl px-2 md:px-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4A359]/60 bg-white/95 px-4 py-2.5 text-xs text-[#1F1A17] shadow-sm">
                <p className="font-medium text-[#352E28]">
                  {actionError ||
                    (migration005Missing
                      ? 'Supabase chưa mở quyền chỉnh sửa công khai cho khách (Migration 005). Hãy sao chép SQL và chạy trong Supabase SQL Editor rồi bấm Kiểm tra lại.'
                      : 'Supabase đã kết nối nhưng chưa tạo bảng dữ liệu (public.album_photos). Hãy chạy file SQL migration trong Supabase SQL Editor rồi bấm Kiểm tra lại.')}
                </p>

                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  {(schemaMissing || migration005Missing) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const sqlToCopy = schemaMissing
                            ? SUPABASE_BOOTSTRAP_SQL
                            : SUPABASE_GUEST_ACCESS_MIGRATION_SQL;
                          void navigator.clipboard?.writeText(sqlToCopy).then(() => {
                            setSqlCopied(true);
                            window.setTimeout(() => setSqlCopied(false), 2500);
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F1A17]/20 bg-[#FAF6EE] px-3 py-1.5 text-xs font-medium text-[#1F1A17] hover:bg-[#F3ECE0] transition-colors cursor-pointer"
                      >
                        {sqlCopied ? (
                          <Check className="h-3.5 w-3.5 text-[#1E4D38]" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />
                        )}
                        <span>
                          {sqlCopied
                            ? 'Đã sao chép SQL'
                            : schemaMissing
                            ? 'Sao chép SQL khởi tạo'
                            : 'Sao chép SQL mở quyền công khai'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMigration005Missing(false);
                          setActionError('');
                          setSubscriptionEpoch((n) => n + 1);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E4D38] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#163A2A] transition-colors cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Kiểm tra lại</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setActionError('');
                      setMigration005Missing(false);
                      if (schemaMissing) {
                        setSchemaBannerDismissed(true);
                      }
                    }}
                    aria-label="Đóng thông báo"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#5C5147] hover:bg-[#1F1A17]/5 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Main Photobook Canvas */}
          <main id="top" className="relative z-20 flex-1 mx-auto w-full max-w-6xl px-2 md:px-4">
            {/* Compact Header Intro */}
            <section className="pt-5 pb-5 md:pt-6 md:pb-6 text-center max-w-2xl mx-auto">
              <p className="text-xs font-semibold tracking-wide text-[#991B1B]">
                Giáng Sinh An Lành · Mùa Đông 2026
              </p>
              <h1 className="mt-1.5 font-serif text-[clamp(1.85rem,3.4vw,2.75rem)] font-semibold leading-[1.15] tracking-tight text-[#1F1A17] [text-wrap:balance]">
                Photobook Kỷ Niệm Mùa Giáng Sinh
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5C5147]">
                Nhấp đúp vào trang để viết chữ trực tiếp (đầy trang sẽ tự sang trang sau), chọn 1
                hoặc nhiều ảnh cùng lúc để thêm (tối đa 2 ảnh/trang) và kéo thả tự do.
              </p>
            </section>

            {/* Interactive Double-Page Photobook */}
            <section id="album-grid" aria-label="Album photobook Giáng sinh" className="pb-14">
              <PhotobookSpread
                photos={photos}
                pageTexts={pageTexts}
                remotePresences={activeRemotePresences}
                remoteDeltas={collabRemoteDeltas}
                spreadIndex={spreadIndex}
                totalSpreads={totalSpreads}
                maxSpreads={MAX_SPREADS}
                canEdit={true}
                onPrevSpread={handlePrevSpread}
                onNextSpread={handleNextSpread}
                onMovePhoto={handleMovePhoto}
                onPagePhotoLimitReached={(targetIdx) =>
                  setActionError(
                    `Trang ${targetIdx + 1} đã đủ tối đa ${MAX_PHOTOS_PER_PAGE} ảnh. Vui lòng thả sang trang khác.`
                  )
                }
                onSelectPhoto={(selected) => setSelectedPhotoId(selected.id)}
                onChangePageText={handleChangePageText}
                onReflowPageText={handleReflowPageText}
                onBackspaceAtPageStart={handleBackspaceAtPageStart}
                onDeleteAtPageEnd={handleDeleteAtPageEnd}
                onResizeReflow={handleResizeReflow}
                onPageTextOverflow={handlePageTextOverflow}
                pendingTextFocus={pendingTextFocus}
                onPendingTextFocusApplied={() => setPendingTextFocus(null)}
                onFlushPageText={(pageIdx, finalText) => {
                  const session = collabSessionsRef.current[pageIdx];
                  if (session) {
                    session.applyLocalText(finalText);
                  }
                  void flushPageText(pageIdx, session ? session.getText() : finalText, true);
                }}
                onCursorChange={handleCursorChange}
              />
            </section>
          </main>

          {/* Quiet Editorial Footer */}
          <footer className="relative z-20 mx-auto w-full max-w-6xl px-2 md:px-4 py-5 border-t border-[#1F1A17]/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#5C5147]">
            <p>Ký Ức Giáng Sinh · Photobook lưu giữ khoảnh khắc & lời chúc an lành.</p>

            <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-5">
              <a
                href="/privacy.html"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigateLegal('privacy');
                }}
                className="hover:text-[#991B1B] transition-colors whitespace-nowrap"
              >
                Chính sách bảo mật
              </a>

              <a
                href="/terms.html"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigateLegal('terms');
                }}
                className="hover:text-[#991B1B] transition-colors whitespace-nowrap"
              >
                Điều khoản dịch vụ
              </a>
            </div>
          </footer>
        </div>
      </div>

      {/* Modal Layer (z-50) */}
      <ZoomAlbumModal
        photo={selectedPhoto}
        currentIndex={selectedIndex}
        totalCount={photos.length}
        onClose={() => setSelectedPhotoId(null)}
        onPrev={handlePrevPhoto}
        onNext={handleNextPhoto}
        onDeletePhoto={handleDeletePhoto}
      />

      <GuideModal isOpen={isGuideOpen} onClose={handleCloseGuide} />

      <DevInspectorModal
        isOpen={isDevModalOpen}
        photos={photos}
        pageTexts={pageTexts}
        totalSpreads={totalSpreads}
        activePresences={activePresences}
        isResetting={isResetting}
        onResetAlbum={handleResetAlbum}
        onClose={() => setIsDevModalOpen(false)}
      />
    </>
  );
}

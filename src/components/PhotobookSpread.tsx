import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { MAX_PHOTOS_PER_PAGE, type AlbumPhoto } from '../data/albumPhotos';
import { PhotoFrameCard } from './PhotoFrameCard';
import { PageEditableText, type CursorUpdatePayload, type RemoteTextDelta } from './PageEditableText';
import type { AlbumPresence } from '../services/sharedAlbumService';
import type { PageMeasureMetrics } from '../utils/pagePagination';

interface PhotobookSpreadProps {
  photos: AlbumPhoto[];
  pageTexts: Record<number, string>;
  remotePresences: AlbumPresence[];
  remoteDeltas?: Record<number, RemoteTextDelta>;
  spreadIndex: number;
  totalSpreads: number;
  maxSpreads: number;
  canEdit: boolean;
  onPrevSpread: () => void;
  onNextSpread: () => void;
  onMovePhoto: (photoId: string, targetPageIndex: number, posX: number, posY: number) => void;
  onPagePhotoLimitReached?: (targetPageIndex: number) => void;
  onSelectPhoto: (photo: AlbumPhoto) => void;
  onChangePageText: (pageIndex: number, text: string) => void;
  onReflowPageText?: (
    pageIndex: number,
    nextText: string,
    caretOffset: number,
    metrics: PageMeasureMetrics,
    maxHeight: number
  ) => { movedToOtherPage?: boolean } | void;
  onBackspaceAtPageStart?: (
    pageIndex: number,
    metrics: PageMeasureMetrics | null,
    maxHeight: number
  ) => void;
  onDeleteAtPageEnd?: (
    pageIndex: number,
    metrics: PageMeasureMetrics | null,
    maxHeight: number
  ) => void;
  onResizeReflow?: (
    pageIndex: number,
    metrics: PageMeasureMetrics,
    maxHeight: number
  ) => void;
  onPageTextOverflow?: (
    pageIndex: number,
    keepText: string,
    overflowText: string,
    caretInOverflowOffset: number | null
  ) => void;
  pendingTextFocus?: { pageIndex: number; caretOffset: number } | null;
  onPendingTextFocusApplied?: () => void;
  onFlushPageText?: (pageIndex: number, text: string) => void;
  onCursorChange?: (pageIndex: number, focused: boolean, cursor?: CursorUpdatePayload) => void;
  onRequireAuth?: () => void;
}

interface ActiveDragState {
  photo: AlbumPhoto;
  index: number;
  offsetX: number;
  offsetY: number;
  clientX: number;
  clientY: number;
  width: number;
  height: number;
}

const EDGE_AUTOFLIP_DELAY_MS = 500;
const EDGE_ZONE_INSET_PX = 46;
const EDGE_ZONE_OUTSIDE_PX = 96;

export function PhotobookSpread({
  photos,
  pageTexts,
  remotePresences,
  remoteDeltas,
  spreadIndex,
  maxSpreads,
  canEdit,
  onPrevSpread,
  onNextSpread,
  onMovePhoto,
  onPagePhotoLimitReached,
  onSelectPhoto,
  onChangePageText,
  onReflowPageText,
  onBackspaceAtPageStart,
  onDeleteAtPageEnd,
  onResizeReflow,
  onPageTextOverflow,
  pendingTextFocus = null,
  onPendingTextFocusApplied,
  onFlushPageText,
  onCursorChange,
  onRequireAuth,
}: PhotobookSpreadProps) {
  const leftPageIndex = spreadIndex * 2;
  const rightPageIndex = spreadIndex * 2 + 1;

  const bookCoverRef = useRef<HTMLDivElement | null>(null);
  const leftPageRef = useRef<HTMLDivElement | null>(null);
  const rightPageRef = useRef<HTMLDivElement | null>(null);
  const leftEditorRef = useRef<HTMLDivElement | null>(null);
  const rightEditorRef = useRef<HTMLDivElement | null>(null);
  const dragOverlayRef = useRef<HTMLDivElement | null>(null);

  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const [focusedTextPage, setFocusedTextPage] = useState<number | null>(null);

  useEffect(() => {
    if (!pendingTextFocus) return;
    if (pendingTextFocus.pageIndex === leftPageIndex || pendingTextFocus.pageIndex === rightPageIndex) {
      setFocusedTextPage(pendingTextFocus.pageIndex);
    }
  }, [pendingTextFocus, leftPageIndex, rightPageIndex]);

  const activeDragRef = useRef<ActiveDragState | null>(null);
  activeDragRef.current = activeDrag;

  const livePointerRef = useRef<{ clientX: number; clientY: number }>({ clientX: 0, clientY: 0 });
  const lastDragEndAtRef = useRef<number>(0);
  const edgeHoverRef = useRef<'prev' | 'next' | null>(null);
  const edgeTimerRef = useRef<number | null>(null);

  const latestRef = useRef({
    photos,
    spreadIndex,
    maxSpreads,
    leftPageIndex,
    rightPageIndex,
    onPrevSpread,
    onNextSpread,
    onMovePhoto,
    onPagePhotoLimitReached,
  });
  latestRef.current = {
    photos,
    spreadIndex,
    maxSpreads,
    leftPageIndex,
    rightPageIndex,
    onPrevSpread,
    onNextSpread,
    onMovePhoto,
    onPagePhotoLimitReached,
  };

  const isDraggingActive = activeDrag !== null;

  useEffect(() => {
    if (!isDraggingActive) return;

    const clearEdgeTimer = () => {
      if (edgeTimerRef.current !== null) {
        window.clearTimeout(edgeTimerRef.current);
        edgeTimerRef.current = null;
      }
    };

    const scheduleFlipForEdge = (dir: 'prev' | 'next') => {
      clearEdgeTimer();
      edgeTimerRef.current = window.setTimeout(() => {
        edgeTimerRef.current = null;
        const latest = latestRef.current;

        if (dir === 'prev' && latest.spreadIndex > 0) {
          latest.onPrevSpread();
          if (latest.spreadIndex - 1 > 0) {
            scheduleFlipForEdge('prev');
          } else {
            edgeHoverRef.current = null;
          }
        } else if (dir === 'next' && latest.spreadIndex < latest.maxSpreads - 1) {
          latest.onNextSpread();
          if (latest.spreadIndex + 1 < latest.maxSpreads - 1) {
            scheduleFlipForEdge('next');
          } else {
            edgeHoverRef.current = null;
          }
        } else {
          edgeHoverRef.current = null;
        }
      }, EDGE_AUTOFLIP_DELAY_MS);
    };

    const detectEdgeHover = (clientX: number, clientY: number): 'prev' | 'next' | null => {
      const bookRect = bookCoverRef.current?.getBoundingClientRect();
      if (!bookRect) return null;

      if (clientY < bookRect.top - 48 || clientY > bookRect.bottom + 48) {
        return null;
      }

      const latest = latestRef.current;
      if (
        latest.spreadIndex > 0 &&
        clientX <= bookRect.left + EDGE_ZONE_INSET_PX &&
        clientX >= bookRect.left - EDGE_ZONE_OUTSIDE_PX
      ) {
        return 'prev';
      }

      if (
        latest.spreadIndex < latest.maxSpreads - 1 &&
        clientX >= bookRect.right - EDGE_ZONE_INSET_PX &&
        clientX <= bookRect.right + EDGE_ZONE_OUTSIDE_PX
      ) {
        return 'next';
      }

      return null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      livePointerRef.current = { clientX: e.clientX, clientY: e.clientY };
      const drag = activeDragRef.current;
      if (drag && dragOverlayRef.current) {
        dragOverlayRef.current.style.transform = `translate3d(${e.clientX - drag.offsetX}px, ${
          e.clientY - drag.offsetY
        }px, 0)`;
      }

      const nextEdge = detectEdgeHover(e.clientX, e.clientY);
      if (nextEdge !== edgeHoverRef.current) {
        edgeHoverRef.current = nextEdge;
        if (nextEdge) {
          scheduleFlipForEdge(nextEdge);
        } else {
          clearEdgeTimer();
        }
      }
    };

    const handlePointerEnd = (e: PointerEvent, cancelled: boolean) => {
      clearEdgeTimer();
      edgeHoverRef.current = null;

      const drag = activeDragRef.current;
      if (drag) {
        lastDragEndAtRef.current = Date.now();
      }
      setActiveDrag(null);
      if (!drag || cancelled) return;

      const leftRect = leftPageRef.current?.getBoundingClientRect();
      const rightRect = rightPageRef.current?.getBoundingClientRect();
      const latest = latestRef.current;

      const visualLeft = e.clientX - drag.offsetX;
      const visualTop = e.clientY - drag.offsetY;
      const cardWidth = drag.width || 192;
      const cardHeight = drag.height || 224;

      const newCenterX = visualLeft + cardWidth / 2;
      const newCenterY = visualTop + cardHeight / 2;

      let targetPageIndex = latest.leftPageIndex;
      let targetRect = leftRect ?? rightRect;
      if (!targetRect) return;

      if (leftRect && rightRect) {
        const distLeft =
          Math.max(leftRect.left - newCenterX, 0, newCenterX - leftRect.right) +
          Math.max(leftRect.top - newCenterY, 0, newCenterY - leftRect.bottom);
        const distRight =
          Math.max(rightRect.left - newCenterX, 0, newCenterX - rightRect.right) +
          Math.max(rightRect.top - newCenterY, 0, newCenterY - rightRect.bottom);

        const hitLeft =
          e.clientX >= leftRect.left &&
          e.clientX <= leftRect.right &&
          e.clientY >= leftRect.top &&
          e.clientY <= leftRect.bottom;
        const hitRight =
          e.clientX >= rightRect.left &&
          e.clientX <= rightRect.right &&
          e.clientY >= rightRect.top &&
          e.clientY <= rightRect.bottom;

        if (hitRight || (!hitLeft && distRight < distLeft)) {
          targetPageIndex = latest.rightPageIndex;
          targetRect = rightRect;
        } else {
          targetPageIndex = latest.leftPageIndex;
          targetRect = leftRect;
        }
      }

      if (targetPageIndex !== drag.photo.pageIndex) {
        const targetCount = latest.photos.filter((p) => p.pageIndex === targetPageIndex).length;
        if (targetCount >= MAX_PHOTOS_PER_PAGE) {
          latest.onPagePhotoLimitReached?.(targetPageIndex);
          return;
        }
      }

      const newLeftRelative = visualLeft - targetRect.left;
      const newTopRelative = visualTop - targetRect.top;

      const maxXPct = Math.max(4, ((targetRect.width - cardWidth - 10) / targetRect.width) * 100);
      const maxYPct = Math.max(4, ((targetRect.height - cardHeight - 10) / targetRect.height) * 100);

      const clampedX = Math.min(maxXPct, Math.max(2, (newLeftRelative / targetRect.width) * 100));
      const clampedY = Math.min(maxYPct, Math.max(3, (newTopRelative / targetRect.height) * 100));

      latest.onMovePhoto(
        drag.photo.id,
        targetPageIndex,
        Number(clampedX.toFixed(1)),
        Number(clampedY.toFixed(1))
      );
    };

    const onUp = (e: PointerEvent) => handlePointerEnd(e, false);
    const onCancel = (e: PointerEvent) => handlePointerEnd(e, true);

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);

    return () => {
      clearEdgeTimer();
      edgeHoverRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [isDraggingActive]);

  const handleStartCardDrag = (
    photo: AlbumPhoto,
    index: number,
    startRect: DOMRect,
    clientX: number,
    clientY: number,
    grabClientX?: number,
    grabClientY?: number
  ) => {
    if (!canEdit) {
      onRequireAuth?.();
      return;
    }
    lastDragEndAtRef.current = Date.now();
    if (focusedTextPage !== null) {
      setFocusedTextPage(null);
    }
    if (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable) {
      document.activeElement.blur();
    }
    livePointerRef.current = { clientX, clientY };
    setActiveDrag({
      photo,
      index,
      offsetX: (grabClientX ?? clientX) - startRect.left,
      offsetY: (grabClientY ?? clientY) - startRect.top,
      clientX,
      clientY,
      width: startRect.width,
      height: startRect.height,
    });
  };

  const leftPhotos = photos.filter((p) => p.pageIndex === leftPageIndex);
  const rightPhotos = photos.filter((p) => p.pageIndex === rightPageIndex);

  const focusPageEditor = (pageIdx: number, isRightPage: boolean) => {
    if (!canEdit) {
      onRequireAuth?.();
      return;
    }
    setFocusedTextPage(pageIdx);
    requestAnimationFrame(() => {
      const editorEl = isRightPage ? rightEditorRef.current : leftEditorRef.current;
      if (editorEl) {
        editorEl.focus();
      }
    });
  };

  const renderPageContent = (pageIdx: number, pagePhotos: AlbumPhoto[], isRightPage: boolean) => {
    const pageText = pageTexts[pageIdx] ?? '';
    const pagePresences = remotePresences.filter(
      (p) => p.isEditingText && p.pageIndex === pageIdx
    );

    return (
      <div
        onDoubleClick={(e) => {
          if (Date.now() - lastDragEndAtRef.current < 350) return;
          const target = e.target as HTMLElement;
          if (
            target.closest('[data-photo-card]') ||
            target.closest('button') ||
            target.closest('[contenteditable="true"]')
          ) {
            return;
          }
          focusPageEditor(pageIdx, isRightPage);
        }}
        className={`relative flex flex-col h-[436px] sm:h-[464px] lg:h-[476px] bg-[#FDF9F1] p-4 sm:p-5 overflow-hidden ${
          isRightPage
            ? 'rounded-b-xl lg:rounded-bl-none lg:rounded-r-xl shadow-[inset_16px_0_24px_-16px_rgba(45,32,16,0.16)]'
            : 'rounded-t-xl lg:rounded-tr-none lg:rounded-l-xl shadow-[inset_-16px_0_24px_-16px_rgba(45,32,16,0.16)]'
        }`}
      >
        {/* Faint Archival Ruled Paper Border */}
        <div
          className="pointer-events-none absolute inset-3 rounded-lg border border-[#D8CBB4]/45"
          aria-hidden="true"
        />

        {/* Page Header Info */}
        <div className="relative z-10 shrink-0 flex items-center justify-between gap-2 px-2 pt-1 pb-2 text-[11px] text-[#7A6B5D] select-none">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-serif italic shrink-0">
              {isRightPage ? 'Trang phải' : 'Trang trái'} · {pagePhotos.length}/{MAX_PHOTOS_PER_PAGE} ảnh
            </span>
            {pagePresences.length > 0 && (
              <span
                className="truncate font-medium"
                style={{ color: pagePresences[0].color }}
                title={pagePresences.map((p) => p.displayName).join(', ')}
              >
                · Đang sửa: {pagePresences.map((p) => p.displayName).join(', ')}
              </span>
            )}
          </div>
          <span className="tabular-nums font-medium shrink-0">
            Trang {String(pageIdx + 1).padStart(2, '0')}
          </span>
        </div>

        {/* Fixed-Size Page Body: Independent Text Layer + Independent Absolute Photo Layer */}
        <div
          ref={isRightPage ? rightPageRef : leftPageRef}
          className="relative flex-1 min-h-0"
        >
          {/* Independent Fixed-Width Text Container (never narrowed by photos) */}
          <div className="relative z-10 w-full h-full px-2 pt-1 pb-2">
            <PageEditableText
              pageIndex={pageIdx}
              value={pageText}
              canEdit={canEdit}
              isEditing={focusedTextPage === pageIdx}
              remotePresences={pagePresences}
              remoteDelta={remoteDeltas?.[pageIdx]}
              pageBodyRef={isRightPage ? rightPageRef : leftPageRef}
              editorRefExternal={isRightPage ? rightEditorRef : leftEditorRef}
              initialCaretOffset={
                pendingTextFocus?.pageIndex === pageIdx ? pendingTextFocus.caretOffset : null
              }
              onInitialCaretApplied={onPendingTextFocusApplied}
              placeholder={
                pagePhotos.length === 0
                  ? 'Nhấp đúp vào trang trống để viết câu chuyện, hồi ức hoặc lời chúc Giáng sinh...'
                  : 'Nhấp đúp để viết lời kể tại đây — trang đầy sẽ tự động chuyển sang trang sau...'
              }
              onChange={(nextText) => onChangePageText(pageIdx, nextText)}
              onReflowRequest={(nextText, caretOffset, metrics, maxHeight) =>
                onReflowPageText?.(pageIdx, nextText, caretOffset, metrics, maxHeight)
              }
              onBackspaceAtStart={(metrics, maxHeight) =>
                onBackspaceAtPageStart?.(pageIdx, metrics, maxHeight)
              }
              onDeleteAtEnd={(metrics, maxHeight) =>
                onDeleteAtPageEnd?.(pageIdx, metrics, maxHeight)
              }
              onContainerResize={(metrics, maxHeight) =>
                onResizeReflow?.(pageIdx, metrics, maxHeight)
              }
              onOverflow={(keepText, overflowText, caretInOverflowOffset) => {
                onPageTextOverflow?.(pageIdx, keepText, overflowText, caretInOverflowOffset);
              }}
              onRequestEdit={() => {
                if (Date.now() - lastDragEndAtRef.current < 350) return;
                focusPageEditor(pageIdx, isRightPage);
              }}
              onBlurFlush={(finalText) => onFlushPageText?.(pageIdx, finalText)}
              onCursorChange={(cursor) => onCursorChange?.(pageIdx, true, cursor)}
              onRequireAuth={onRequireAuth}
              onFocusChange={(focused) => {
                if (focused) {
                  setFocusedTextPage(pageIdx);
                  onCursorChange?.(pageIdx, true);
                } else {
                  setFocusedTextPage((curr) => (curr === pageIdx ? null : curr));
                  onCursorChange?.(pageIdx, false);
                }
              }}
            />
          </div>

          {/* Independent Free-Form Photo Layer (pointer-events-none wrapper lets clicks pass to text) */}
          {pagePhotos.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-20">
              {pagePhotos.map((photo) => {
                const globalIdx = photos.findIndex((p) => p.id === photo.id);
                return (
                  <PhotoFrameCard
                    key={photo.id}
                    photo={photo}
                    index={globalIdx >= 0 ? globalIdx : 0}
                    layoutMode="absolute"
                    isDragging={activeDrag?.photo.id === photo.id}
                    onSelect={onSelectPhoto}
                    onDragStart={handleStartCardDrag}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-5xl">
      {/* Photobook Top Info Strip */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#544639]">
          <BookOpen className="h-4 w-4 text-[#991B1B]" aria-hidden="true" />
          <span className="font-medium tabular-nums">
            Trang {String(leftPageIndex + 1).padStart(2, '0')}–
            {String(rightPageIndex + 1).padStart(2, '0')}
          </span>
          <span className="hidden sm:inline text-[#8A7968]" aria-hidden="true">
            ·
          </span>
          <span className="hidden sm:inline text-[#6B5D52]">
            Kéo ảnh sang bìa sách 0,5 giây để tự động lật trang
          </span>
        </div>
      </div>

      {/* Physical Red Hardcover Photobook Spread */}
      <div
        ref={bookCoverRef}
        className="relative rounded-2xl bg-[#991B1B] p-2.5 sm:p-3.5 md:p-4 shadow-[0_26px_60px_-16px_rgba(45,14,14,0.45),0_10px_24px_-8px_rgba(45,14,14,0.28)] border border-[#D4A359]/55"
      >
        {/* Subtle Gold Brass Corner Protectors on Hardcover */}
        <span
          className="pointer-events-none absolute top-1.5 left-1.5 w-5 h-5 border-t-2 border-l-2 border-[#E6C17A]/80 rounded-tl-xl"
          aria-hidden="true"
        />
        <span
          className="pointer-events-none absolute top-1.5 right-1.5 w-5 h-5 border-t-2 border-r-2 border-[#E6C17A]/80 rounded-tr-xl"
          aria-hidden="true"
        />
        <span
          className="pointer-events-none absolute bottom-1.5 left-1.5 w-5 h-5 border-b-2 border-l-2 border-[#E6C17A]/80 rounded-bl-xl"
          aria-hidden="true"
        />
        <span
          className="pointer-events-none absolute bottom-1.5 right-1.5 w-5 h-5 border-b-2 border-r-2 border-[#E6C17A]/80 rounded-br-xl"
          aria-hidden="true"
        />

        {/* Evergreen Silk Ribbon Bookmark Hanging at Bottom Spine */}
        <div
          className="hidden lg:block pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 z-30"
          aria-hidden="true"
        >
          <div className="w-4 h-8 bg-[#1E4D38] shadow-md [clip-path:polygon(0_0,100%_0,100%_100%,50%_75%,0_100%)]" />
        </div>

        {/* Stacked Paper Thickness Edge Illusion */}
        <div className="relative rounded-xl bg-[#EAE0CE] p-[3px] shadow-inner">
          <AnimatePresence mode="wait">
            <motion.div
              key={spreadIndex}
              initial={{ opacity: 0, rotateX: 2, scale: 0.99 }}
              animate={{ opacity: 1, rotateX: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.99 }}
              transition={{ duration: 0.24, ease: 'easeOut' }}
              className="relative grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#C9B79B]/70"
            >
              {renderPageContent(leftPageIndex, leftPhotos, false)}
              {renderPageContent(rightPageIndex, rightPhotos, true)}

              {/* Center Book Spine Shadow on Desktop */}
              <div
                className="hidden lg:block pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-8 bg-gradient-to-r from-transparent via-[#2D2010]/15 to-transparent z-20"
                aria-hidden="true"
              />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Bottom Arrow Page-Turn Navigation (auto-adds up to 100 pages) */}
      <div className="mt-7 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={onPrevSpread}
          disabled={spreadIndex === 0}
          aria-label="Trang trước"
          title="Trang trước"
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#8F7756]/35 bg-white/90 text-[#3B3128] shadow-sm hover:bg-[#991B1B] hover:text-white hover:border-[#991B1B] disabled:opacity-35 disabled:hover:bg-white/90 disabled:hover:text-[#3B3128] disabled:hover:border-[#8F7756]/35 disabled:cursor-not-allowed transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991B1B]"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <span className="min-w-[84px] text-center text-xs font-medium text-[#544639] tabular-nums select-none">
          Trang {String(leftPageIndex + 1).padStart(2, '0')}–
          {String(rightPageIndex + 1).padStart(2, '0')}
        </span>

        <button
          type="button"
          onClick={onNextSpread}
          disabled={spreadIndex >= maxSpreads - 1}
          aria-label="Trang sau"
          title="Trang sau"
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#8F7756]/35 bg-white/90 text-[#3B3128] shadow-sm hover:bg-[#991B1B] hover:text-white hover:border-[#991B1B] disabled:opacity-35 disabled:hover:bg-white/90 disabled:hover:text-[#3B3128] disabled:hover:border-[#8F7756]/35 disabled:cursor-not-allowed transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991B1B]"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Persistent Floating Drag Overlay Across Page Flips */}
      {activeDrag &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dragOverlayRef}
            style={{
              transform: `translate3d(${livePointerRef.current.clientX - activeDrag.offsetX}px, ${
                livePointerRef.current.clientY - activeDrag.offsetY
              }px, 0)`,
              width: `${activeDrag.width}px`,
            }}
            className="fixed left-0 top-0 z-[70] pointer-events-none select-none will-change-transform"
          >
            <PhotoFrameCard
              photo={activeDrag.photo}
              index={activeDrag.index}
              isOverlayPreview
              onSelect={onSelectPhoto}
            />
          </div>,
          document.body
        )}
    </div>
  );
}

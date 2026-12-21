import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AlbumPresence } from '../services/sharedAlbumService';
import type { YTextDeltaOp } from '../services/collaborativeDocService';
import {
  getParagraphBounds,
  getSelectionCharOffsets,
  measureCollaboratorGeometry,
  restoreSelectionOffsets,
  type CollaboratorGeometry,
} from '../utils/textCursorGeometry';
import {
  extractPageMeasureMetrics,
  MAX_PAGE_TEXT_CHARS,
  type PageMeasureMetrics,
} from '../utils/pagePagination';

export interface CursorUpdatePayload {
  cursorOffset: number;
  selectionEndOffset: number;
  activeParagraphStart: number;
  activeParagraphEnd: number;
}

export interface RemoteTextDelta {
  seq: number;
  delta: YTextDeltaOp[];
}

interface PageEditableTextProps {
  pageIndex: number;
  value: string;
  placeholder: string;
  canEdit?: boolean;
  isEditing?: boolean;
  remotePresences?: AlbumPresence[];
  remoteDelta?: RemoteTextDelta;
  onChange: (nextValue: string) => void;
  onRequestEdit?: () => void;
  onBlurFlush?: (finalValue: string) => void;
  onFocusChange?: (focused: boolean) => void;
  onCursorChange?: (cursor: CursorUpdatePayload) => void;
  onRequireAuth?: () => void;
  onOverflow?: (keepText: string, overflowText: string, caretInOverflowOffset: number | null) => void;
  onReflowRequest?: (
    nextText: string,
    caretOffset: number,
    metrics: PageMeasureMetrics,
    maxHeight: number
  ) => { movedToOtherPage?: boolean } | void;
  onBackspaceAtStart?: (metrics: PageMeasureMetrics | null, maxHeight: number) => void;
  onDeleteAtEnd?: (metrics: PageMeasureMetrics | null, maxHeight: number) => void;
  onContainerResize?: (metrics: PageMeasureMetrics, maxHeight: number) => void;
  initialCaretOffset?: number | null;
  onInitialCaretApplied?: () => void;
  pageBodyRef?: React.RefObject<HTMLDivElement | null>;
  editorRefExternal?: React.MutableRefObject<HTMLDivElement | null>;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(153, 27, 27, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shiftOffsetByDelta(offset: number, delta: YTextDeltaOp[]): number {
  let pos = 0;
  let nextOffset = offset;

  for (const op of delta) {
    if (typeof op.retain === 'number') {
      pos += op.retain;
    } else if (typeof op.insert === 'string') {
      const len = op.insert.length;
      if (pos <= nextOffset) {
        nextOffset += len;
      }
      pos += len;
    } else if (typeof op.delete === 'number') {
      if (pos < nextOffset) {
        const removed = Math.min(op.delete, nextOffset - pos);
        nextOffset -= removed;
      }
    }
  }

  return Math.max(0, nextOffset);
}

export function PageEditableText({
  pageIndex,
  value,
  placeholder,
  canEdit = true,
  isEditing = true,
  remotePresences = [],
  remoteDelta,
  onChange,
  onRequestEdit,
  onBlurFlush,
  onFocusChange,
  onCursorChange,
  onRequireAuth,
  onOverflow: _onOverflow,
  onReflowRequest,
  onBackspaceAtStart,
  onDeleteAtEnd,
  onContainerResize,
  initialCaretOffset = null,
  onInitialCaretApplied,
  pageBodyRef,
  editorRefExternal,
}: PageEditableTextProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const internalRef = useRef<HTMLDivElement | null>(null);
  const lastEmittedRef = useRef<string>(value);
  const isComposingRef = useRef<boolean>(false);
  const suppressBlurFlushRef = useRef<boolean>(false);
  const lastAppliedDeltaSeqRef = useRef<number>(0);

  const [geometries, setGeometries] = useState<Record<string, CollaboratorGeometry>>({});
  const [hoveredUid, setHoveredUid] = useState<string | null>(null);
  const [layoutTick, setLayoutTick] = useState(0);

  const setRefs = (el: HTMLDivElement | null) => {
    internalRef.current = el;
    if (editorRefExternal) {
      editorRefExternal.current = el;
    }
  };

  // Focus & hydrate freshly mounted contentEditable when user double-clicks to edit or auto-advances from previous page
  useEffect(() => {
    if (!canEdit || !isEditing) return;
    const el = internalRef.current;
    if (!el) return;
    suppressBlurFlushRef.current = false;
    if (el.innerText.replace(/\r\n/g, '\n') !== value) {
      el.innerText = value;
    }
    lastEmittedRef.current = value;
    const targetOffset =
      typeof initialCaretOffset === 'number'
        ? Math.min(Math.max(0, initialCaretOffset), value.length)
        : value.length;
    if (document.activeElement !== el || typeof initialCaretOffset === 'number') {
      el.focus();
      restoreSelectionOffsets(el, targetOffset, targetOffset);
      if (typeof initialCaretOffset === 'number') {
        onInitialCaretApplied?.();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, isEditing, pageIndex, initialCaretOffset]);

  // Sync DOM text on page switch or external remote character updates (preserving active caret)
  useEffect(() => {
    const el = internalRef.current;
    if (!el || !canEdit || !isEditing) {
      lastEmittedRef.current = value;
      return;
    }

    if (isComposingRef.current) {
      return;
    }

    const isFocused = document.activeElement === el;
    if (!isFocused || value !== lastEmittedRef.current) {
      if (el.innerText.replace(/\r\n/g, '\n') !== value) {
        const savedSelection = isFocused ? getSelectionCharOffsets(el) : null;
        el.innerText = value;

        if (savedSelection && isFocused) {
          let nextStart = savedSelection.start;
          let nextEnd = savedSelection.end;

          if (remoteDelta && remoteDelta.seq !== lastAppliedDeltaSeqRef.current) {
            nextStart = shiftOffsetByDelta(nextStart, remoteDelta.delta);
            nextEnd = shiftOffsetByDelta(nextEnd, remoteDelta.delta);
            lastAppliedDeltaSeqRef.current = remoteDelta.seq;
          }

          restoreSelectionOffsets(
            el,
            Math.min(nextStart, value.length),
            Math.min(nextEnd, value.length)
          );
        }
      }
      lastEmittedRef.current = value;
    }
  }, [pageIndex, value, canEdit, isEditing, remoteDelta]);

  // Re-measure remote cursors & paragraph rects on resize, and notify reflow if page dimensions changed
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof ResizeObserver === 'undefined') return;
    let resizeTimer: number | null = null;
    let prevWidth = 0;
    let prevHeight = 0;

    const observer = new ResizeObserver(() => {
      setLayoutTick((n) => n + 1);
      if (!onContainerResize || !internalRef.current || !pageBodyRef?.current) return;
      const bodyEl = pageBodyRef.current;
      const w = Math.round(bodyEl.clientWidth);
      const h = Math.round(bodyEl.clientHeight);
      if (w <= 0 || h <= 0 || (w === prevWidth && h === prevHeight)) return;
      prevWidth = w;
      prevHeight = h;

      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        if (isComposingRef.current || !internalRef.current || !pageBodyRef?.current) return;
        const metrics = extractPageMeasureMetrics(internalRef.current, pageBodyRef.current);
        const maxHeight = Math.max(80, pageBodyRef.current.clientHeight - 8);
        if (metrics) {
          onContainerResize(metrics, maxHeight);
        }
      }, 180);
    });

    observer.observe(wrapper);
    if (pageBodyRef?.current) {
      observer.observe(pageBodyRef.current);
    }
    return () => {
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      observer.disconnect();
    };
  }, [onContainerResize, pageBodyRef]);

  useLayoutEffect(() => {
    const root = internalRef.current;
    const wrapper = wrapperRef.current;
    if (!root || !wrapper || remotePresences.length === 0) {
      setGeometries((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    const next: Record<string, CollaboratorGeometry> = {};
    for (const p of remotePresences) {
      next[p.uid] = measureCollaboratorGeometry(
        root,
        wrapper,
        p.cursorOffset,
        p.activeParagraphStart,
        p.activeParagraphEnd
      );
    }
    setGeometries(next);
  }, [remotePresences, value, pageIndex, canEdit, isEditing, layoutTick]);

  // Clear hover if collaborator disappears
  useEffect(() => {
    if (hoveredUid && !remotePresences.some((p) => p.uid === hoveredUid)) {
      setHoveredUid(null);
    }
  }, [hoveredUid, remotePresences]);

  const readNormalizedText = (el: HTMLDivElement): string => {
    let raw = el.innerText.replace(/\r\n/g, '\n');
    if (raw === '\n' || raw === '') {
      if (el.innerHTML !== '') {
        el.innerHTML = '';
      }
      return '';
    }
    if (raw.length > MAX_PAGE_TEXT_CHARS) {
      raw = raw.slice(0, MAX_PAGE_TEXT_CHARS);
      el.innerText = raw;
    }
    return raw;
  };

  const emitCursorPosition = (plainTextOverride?: string) => {
    if (!canEdit || !onCursorChange || !internalRef.current) return;
    const el = internalRef.current;
    if (document.activeElement !== el) return;
    const text = plainTextOverride ?? readNormalizedText(el);
    const offsets = getSelectionCharOffsets(el);
    const cursorOffset = offsets ? offsets.start : text.length;
    const selectionEndOffset = offsets ? offsets.end : cursorOffset;
    const bounds = getParagraphBounds(text, cursorOffset);

    onCursorChange({
      cursorOffset: Math.min(MAX_PAGE_TEXT_CHARS, cursorOffset),
      selectionEndOffset: Math.min(MAX_PAGE_TEXT_CHARS, selectionEndOffset),
      activeParagraphStart: Math.min(MAX_PAGE_TEXT_CHARS, bounds.start),
      activeParagraphEnd: Math.min(MAX_PAGE_TEXT_CHARS, bounds.end),
    });
  };

  const getMeasurementContext = (el: HTMLDivElement) => {
    const container = pageBodyRef?.current;
    if (!container || container.clientHeight <= 0) return null;
    const metrics = extractPageMeasureMetrics(el, container);
    if (!metrics) return null;
    const maxHeight = Math.max(80, container.clientHeight - 8);
    return { metrics, maxHeight };
  };

  const commitEditedText = (el: HTMLDivElement) => {
    const next = readNormalizedText(el);
    lastEmittedRef.current = next;

    const offsets = getSelectionCharOffsets(el);
    const caretOffset = offsets ? offsets.start : next.length;
    const ctx = getMeasurementContext(el);

    if (onReflowRequest && ctx) {
      const outcome = onReflowRequest(next, caretOffset, ctx.metrics, ctx.maxHeight);
      if (outcome?.movedToOtherPage) {
        // Prevent imminent programmatic focus shift to another page from triggering a stale blur flush
        suppressBlurFlushRef.current = true;
        return;
      }
      emitCursorPosition(next);
      return;
    }

    onChange(next);
    emitCursorPosition(next);
  };

  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    if (!canEdit || isComposingRef.current) return;
    commitEditedText(e.currentTarget);
  };

  const handleCompositionStart = () => {
    isComposingRef.current = true;
  };

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLDivElement>) => {
    isComposingRef.current = false;
    if (!canEdit) return;
    commitEditedText(e.currentTarget);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!canEdit) return;
    const plain = e.clipboardData.getData('text/plain');
    if (!plain) return;

    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const textNode = document.createTextNode(plain);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    } else if (internalRef.current) {
      internalRef.current.innerText += plain;
    }

    if (internalRef.current && !isComposingRef.current) {
      commitEditedText(internalRef.current);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!canEdit || isComposingRef.current) return;
    const el = e.currentTarget;

    if (
      e.key === 'Backspace' &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      pageIndex > 0 &&
      onBackspaceAtStart
    ) {
      const offsets = getSelectionCharOffsets(el);
      if (offsets && offsets.start === 0 && offsets.end === 0) {
        e.preventDefault();
        suppressBlurFlushRef.current = true;
        const ctx = getMeasurementContext(el);
        onBackspaceAtStart(ctx?.metrics ?? null, ctx?.maxHeight ?? 0);
        return;
      }
    }

    if (
      e.key === 'Delete' &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      onDeleteAtEnd
    ) {
      const offsets = getSelectionCharOffsets(el);
      const currentText = readNormalizedText(el);
      if (
        offsets &&
        offsets.start === currentText.length &&
        offsets.end === currentText.length
      ) {
        const ctx = getMeasurementContext(el);
        e.preventDefault();
        onDeleteAtEnd(ctx?.metrics ?? null, ctx?.maxHeight ?? 0);
      }
    }
  };

  const handleWrapperMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (remotePresences.length === 0 || !wrapperRef.current) {
      if (hoveredUid) setHoveredUid(null);
      return;
    }

    const wrapperRect = wrapperRef.current.getBoundingClientRect();
    const rx = e.clientX - wrapperRect.left;
    const ry = e.clientY - wrapperRect.top;

    let matchedUid: string | null = null;
    for (const p of remotePresences) {
      const geo = geometries[p.uid];
      if (!geo) continue;

      const nearCaret =
        rx >= geo.caretRect.left - 10 &&
        rx <= geo.caretRect.left + 12 &&
        ry >= geo.caretRect.top - 8 &&
        ry <= geo.caretRect.top + geo.caretRect.height + 6;

      if (nearCaret) {
        matchedUid = p.uid;
        break;
      }

      const insideParagraph = geo.paragraphRects.some(
        (rect) =>
          rx >= rect.left - 4 &&
          rx <= rect.left + rect.width + 4 &&
          ry >= rect.top - 3 &&
          ry <= rect.top + rect.height + 3
      );

      if (insideParagraph) {
        matchedUid = p.uid;
        break;
      }
    }

    if (matchedUid !== hoveredUid) {
      setHoveredUid(matchedUid);
    }
  };

  return (
    <div
      ref={wrapperRef}
      onMouseMove={handleWrapperMouseMove}
      onMouseLeave={() => setHoveredUid(null)}
      className="relative z-0 w-full h-full"
    >
      {/* Live Google Docs Remote Collaborator Highlights & Carets */}
      {remotePresences.length > 0 && (
        <div
          data-cursor-ignore="true"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible z-20"
        >
          {remotePresences.map((p) => {
            const geo = geometries[p.uid];
            if (!geo) return null;
            const isHovered = hoveredUid === p.uid;

            return (
              <div key={p.uid}>
                {geo.paragraphRects.map((rect, idx) => (
                  <div
                    key={`${p.uid}-rect-${idx}`}
                    style={{
                      left: `${rect.left}px`,
                      top: `${rect.top}px`,
                      width: `${rect.width}px`,
                      height: `${rect.height}px`,
                      backgroundColor: hexToRgba(p.color, isHovered ? 0.16 : 0.08),
                      borderBottom: `1px dashed ${hexToRgba(p.color, isHovered ? 0.65 : 0.3)}`,
                    }}
                    className="absolute rounded-[3px] transition-colors duration-150"
                  />
                ))}

                <div
                  style={{
                    left: `${geo.caretRect.left}px`,
                    top: `${geo.caretRect.top}px`,
                    height: `${geo.caretRect.height}px`,
                  }}
                  className="absolute transition-[left,top] duration-150 ease-out"
                >
                  <span
                    style={{ backgroundColor: p.color }}
                    className="block h-full w-[2px] rounded-full shadow-xs"
                  />
                  <span
                    style={{ backgroundColor: p.color }}
                    className="absolute -top-1 -left-[2.5px] h-[7px] w-[7px] rounded-[2px] shadow-xs"
                  />

                  {isHovered && (
                    <div
                      style={{ backgroundColor: p.color }}
                      className="absolute -top-7 left-0 z-30 rounded-md px-2 py-0.5 text-[11px] font-medium text-white shadow-md whitespace-nowrap"
                    >
                      {p.displayName}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!canEdit || !isEditing ? (
        <div
          ref={setRefs}
          onClick={() => {
            if (!canEdit) {
              onRequireAuth?.();
            }
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!canEdit) {
              onRequireAuth?.();
            } else {
              onRequestEdit?.();
            }
          }}
          title={
            canEdit
              ? 'Nhấp đúp để viết hoặc chỉnh sửa nội dung trang'
              : 'Nội dung trang chỉ xem'
          }
          style={{ wordBreak: 'normal', overflowWrap: 'break-word' }}
          className={`w-full min-h-[120px] ${
            canEdit ? 'cursor-default select-none' : 'cursor-pointer'
          } font-serif text-[15px] leading-[1.78] tracking-[0.005em] text-[#28201A] whitespace-pre-wrap`}
        >
          {value ? (
            value
          ) : (
            <span className="text-[#98897A] italic">{placeholder}</span>
          )}
        </div>
      ) : (
        <div
          ref={setRefs}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={`Nội dung văn bản trang ${pageIndex + 1}`}
          data-placeholder={placeholder}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          onPaste={handlePaste}
          onKeyUp={() => emitCursorPosition()}
          onClick={() => emitCursorPosition()}
          onFocus={() => {
            suppressBlurFlushRef.current = false;
            onFocusChange?.(true);
            requestAnimationFrame(() => emitCursorPosition());
          }}
          onBlur={(e) => {
            isComposingRef.current = false;
            onFocusChange?.(false);
            if (suppressBlurFlushRef.current) {
              suppressBlurFlushRef.current = false;
              return;
            }
            const finalVal = readNormalizedText(e.currentTarget);
            lastEmittedRef.current = finalVal;
            onBlurFlush?.(finalVal);
          }}
          style={{ wordBreak: 'normal', overflowWrap: 'break-word' }}
          className="w-full min-h-[120px] cursor-text font-serif text-[15px] leading-[1.78] tracking-[0.005em] text-[#28201A] whitespace-pre-wrap outline-none empty:before:content-[attr(data-placeholder)] empty:before:text-[#98897A] empty:before:italic empty:before:pointer-events-none"
        />
      )}
    </div>
  );
}

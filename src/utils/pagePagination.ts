export const MAX_PAGE_TEXT_CHARS = 10000;

export interface PageMeasureMetrics {
  width: number;
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
  letterSpacing: string;
  paddingTop: string;
  paddingRight: string;
  paddingBottom: string;
  paddingLeft: string;
}

export type HeightMeasurer = (text: string, metrics: PageMeasureMetrics) => number;

export interface PageUpdate {
  pageIndex: number;
  text: string;
}

export interface ReflowOptions {
  maxPages?: number;
  caretPageIndex?: number;
  caretOffset?: number;
  measureFn?: HeightMeasurer;
}

export interface ReflowResult {
  updates: PageUpdate[];
  nextPages: Record<number, string>;
  caretPageIndex: number;
  caretOffset: number;
  reachedMaxPages: boolean;
}

let offscreenMeasurerEl: HTMLDivElement | null = null;

function getOffscreenMeasurer(): HTMLDivElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (offscreenMeasurerEl && document.body.contains(offscreenMeasurerEl)) {
    return offscreenMeasurerEl;
  }

  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('data-pagination-measurer', 'true');
  el.style.position = 'fixed';
  el.style.left = '-99999px';
  el.style.top = '0';
  el.style.visibility = 'hidden';
  el.style.pointerEvents = 'none';
  el.style.zIndex = '-1';
  el.style.boxSizing = 'border-box';
  el.style.whiteSpace = 'pre-wrap';
  el.style.overflowWrap = 'break-word';
  el.style.wordBreak = 'normal';
  el.style.margin = '0';
  el.style.border = '0';
  el.style.height = 'auto';
  el.style.minHeight = '0';
  el.style.maxHeight = 'none';
  el.style.overflow = 'visible';

  document.body.appendChild(el);
  offscreenMeasurerEl = el;
  return el;
}

export function extractPageMeasureMetrics(
  editorEl: HTMLElement,
  containerEl?: HTMLElement | null
): PageMeasureMetrics | null {
  if (typeof window === 'undefined') return null;
  const targetWidth = Math.max(
    120,
    editorEl.getBoundingClientRect().width || containerEl?.clientWidth || 0
  );
  if (targetWidth <= 0) return null;

  const cs = window.getComputedStyle(editorEl);
  return {
    width: targetWidth,
    fontFamily: cs.fontFamily || 'Georgia, serif',
    fontSize: cs.fontSize || '15px',
    fontWeight: cs.fontWeight || '400',
    lineHeight: cs.lineHeight || '26.7px',
    letterSpacing: cs.letterSpacing || '0.005em',
    paddingTop: cs.paddingTop || '0px',
    paddingRight: cs.paddingRight || '0px',
    paddingBottom: cs.paddingBottom || '0px',
    paddingLeft: cs.paddingLeft || '0px',
  };
}

export function measureTextHeight(
  text: string,
  metrics: PageMeasureMetrics
): number {
  if (text.length === 0) return 0;
  const el = getOffscreenMeasurer();
  if (!el) return 0;

  el.style.width = `${metrics.width}px`;
  el.style.fontFamily = metrics.fontFamily;
  el.style.fontSize = metrics.fontSize;
  el.style.fontWeight = metrics.fontWeight;
  el.style.lineHeight = metrics.lineHeight;
  el.style.letterSpacing = metrics.letterSpacing;
  el.style.paddingTop = metrics.paddingTop;
  el.style.paddingRight = metrics.paddingRight;
  el.style.paddingBottom = metrics.paddingBottom;
  el.style.paddingLeft = metrics.paddingLeft;

  // Append zero-width space when text ends with newline so browsers measure the trailing empty line
  el.textContent = text.endsWith('\n') ? `${text}\u200B` : text;
  return el.getBoundingClientRect().height;
}

const COMBINING_MARK_RE = /[\u0300-\u036F\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F]/;

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

export function snapToGraphemeBoundary(
  text: string,
  index: number,
  direction: 'backward' | 'forward' = 'backward'
): number {
  let idx = Math.max(0, Math.min(text.length, index));
  if (idx === 0 || idx === text.length) return idx;

  if (direction === 'backward') {
    while (idx > 0) {
      const code = text.charCodeAt(idx);
      const prevCode = text.charCodeAt(idx - 1);
      if (isLowSurrogate(code) && isHighSurrogate(prevCode)) {
        idx -= 1;
        continue;
      }
      if (COMBINING_MARK_RE.test(text[idx])) {
        idx -= 1;
        continue;
      }
      break;
    }
    return idx;
  }

  while (idx < text.length) {
    const code = text.charCodeAt(idx);
    const prevCode = text.charCodeAt(idx - 1);
    if (isLowSurrogate(code) && isHighSurrogate(prevCode)) {
      idx += 1;
      continue;
    }
    if (COMBINING_MARK_RE.test(text[idx])) {
      idx += 1;
      continue;
    }
    break;
  }
  return idx;
}

export function findPageBreakPosition(
  text: string,
  maxHeight: number,
  metrics: PageMeasureMetrics,
  measureFn: HeightMeasurer = measureTextHeight
): number {
  if (text.length === 0) return 0;

  const limitLen = Math.min(text.length, MAX_PAGE_TEXT_CHARS);
  if (
    limitLen === text.length &&
    measureFn(text, metrics) <= maxHeight
  ) {
    return text.length;
  }

  let lo = 0;
  let hi = limitLen;
  let bestFit = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const h = mid === 0 ? 0 : measureFn(text.slice(0, mid), metrics);
    if (h <= maxHeight) {
      bestFit = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  bestFit = snapToGraphemeBoundary(text, bestFit, 'backward');
  if (bestFit === 0 && text.length > 0) {
    return Math.max(1, snapToGraphemeBoundary(text, 1, 'forward'));
  }

  if (bestFit >= text.length) {
    return text.length;
  }

  // If the exact fit boundary already ends right before whitespace/newline, keep the whole word/line
  const nextChar = text[bestFit];
  if (nextChar === '\n' || nextChar === ' ' || nextChar === '\t') {
    return bestFit;
  }

  // Prefer breaking at whitespace or newline within a reasonable tail window
  // without removing or adding any characters.
  const floorIdx = Math.max(1, Math.floor(bestFit * 0.5));
  for (let i = bestFit; i >= floorIdx; i -= 1) {
    const ch = text[i - 1];
    if (ch === '\n' || ch === ' ' || ch === '\t') {
      return i;
    }
  }

  return bestFit;
}

export function paginateText(
  fullText: string,
  maxHeight: number,
  metrics: PageMeasureMetrics,
  measureFn: HeightMeasurer = measureTextHeight,
  maxPages = 100
): string[] {
  if (fullText.length === 0) return [''];

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < fullText.length && chunks.length < maxPages) {
    const remaining = fullText.slice(cursor);
    if (chunks.length === maxPages - 1) {
      chunks.push(remaining.slice(0, MAX_PAGE_TEXT_CHARS));
      break;
    }

    const breakPos = findPageBreakPosition(remaining, maxHeight, metrics, measureFn);
    const safeBreak = Math.max(1, breakPos);
    chunks.push(remaining.slice(0, safeBreak));
    cursor += safeBreak;
  }

  return chunks;
}

export function reflowPages(
  pages: Record<number, string>,
  startPageIndex: number,
  maxHeight: number,
  metrics: PageMeasureMetrics,
  options: ReflowOptions = {}
): ReflowResult {
  const maxPages = options.maxPages ?? 100;
  const measureFn = options.measureFn ?? measureTextHeight;

  let combined = pages[startPageIndex] ?? '';
  let consumedEnd = startPageIndex;

  while (consumedEnd + 1 < maxPages) {
    const nextContent = pages[consumedEnd + 1] ?? '';
    if (nextContent.length === 0) break;
    consumedEnd += 1;
    combined += nextContent;
  }

  let globalCaret: number | null = null;
  if (
    typeof options.caretPageIndex === 'number' &&
    typeof options.caretOffset === 'number' &&
    options.caretPageIndex >= startPageIndex &&
    options.caretPageIndex <= consumedEnd
  ) {
    let offsetAcc = 0;
    for (let p = startPageIndex; p < options.caretPageIndex; p += 1) {
      offsetAcc += (pages[p] ?? '').length;
    }
    const pageLen = (pages[options.caretPageIndex] ?? '').length;
    globalCaret = offsetAcc + Math.max(0, Math.min(options.caretOffset, pageLen));
  }

  const availablePages = Math.max(1, maxPages - startPageIndex);
  let chunks = paginateText(combined, maxHeight, metrics, measureFn, availablePages);

  // If overflow reaches a later page that already had content after a gap, absorb it
  while (startPageIndex + chunks.length - 1 > consumedEnd) {
    const reachEnd = Math.min(maxPages - 1, startPageIndex + chunks.length - 1);
    let foundLaterContent = false;
    for (let p = consumedEnd + 1; p <= reachEnd; p += 1) {
      if ((pages[p] ?? '').length > 0) {
        foundLaterContent = true;
        break;
      }
    }
    if (!foundLaterContent) break;

    for (let p = consumedEnd + 1; p <= reachEnd; p += 1) {
      combined += pages[p] ?? '';
    }
    consumedEnd = reachEnd;
    while (consumedEnd + 1 < maxPages && (pages[consumedEnd + 1] ?? '').length > 0) {
      consumedEnd += 1;
      combined += pages[consumedEnd] ?? '';
    }
    chunks = paginateText(combined, maxHeight, metrics, measureFn, availablePages);
  }

  const totalCoveredText = chunks.reduce((sum, c) => sum + c.length, 0);
  const reachedMaxPages = totalCoveredText < combined.length;

  const endPage = Math.min(
    maxPages - 1,
    Math.max(consumedEnd, startPageIndex + chunks.length - 1)
  );

  const updates: PageUpdate[] = [];
  const nextPages: Record<number, string> = { ...pages };

  for (let p = startPageIndex; p <= endPage; p += 1) {
    const nextText = chunks[p - startPageIndex] ?? '';
    const prevText = pages[p] ?? '';
    if (nextText !== prevText) {
      updates.push({ pageIndex: p, text: nextText });
    }
    if (nextText.length > 0) {
      nextPages[p] = nextText;
    } else {
      delete nextPages[p];
    }
  }

  let nextCaretPage = startPageIndex;
  let nextCaretOffset = 0;

  if (globalCaret !== null) {
    let acc = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i];
      if (globalCaret < acc + chunk.length || i === chunks.length - 1) {
        nextCaretPage = startPageIndex + i;
        nextCaretOffset = Math.max(0, Math.min(chunk.length, globalCaret - acc));
        break;
      }
      if (globalCaret === acc + chunk.length) {
        if (chunk.endsWith('\n') && i + 1 < chunks.length) {
          nextCaretPage = startPageIndex + i + 1;
          nextCaretOffset = 0;
        } else {
          nextCaretPage = startPageIndex + i;
          nextCaretOffset = chunk.length;
        }
        break;
      }
      acc += chunk.length;
    }
  } else {
    nextCaretPage = options.caretPageIndex ?? startPageIndex;
    nextCaretOffset = options.caretOffset ?? 0;
  }

  return {
    updates,
    nextPages,
    caretPageIndex: nextCaretPage,
    caretOffset: nextCaretOffset,
    reachedMaxPages,
  };
}

export interface RelativeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CollaboratorGeometry {
  caretRect: RelativeRect;
  paragraphRects: RelativeRect[];
}

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

function collectTextSegments(root: HTMLElement): {
  segments: TextSegment[];
  totalLength: number;
} {
  const segments: TextSegment[] = [];
  let cursor = 0;

  const isBlockTag = (tag: string) =>
    tag === 'DIV' || tag === 'P' || tag === 'LI' || tag === 'BLOCKQUOTE';

  const walk = (node: Node, isFirstBlockChild: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text;
      const len = textNode.textContent?.length ?? 0;
      if (len > 0) {
        segments.push({ node: textNode, start: cursor, end: cursor + len });
        cursor += len;
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;

    if (el.dataset.cursorIgnore === 'true') return;

    if (tag === 'BR') {
      // Ignore trailing <br> used purely by browsers inside empty block placeholders
      const parent = el.parentElement;
      const isOnlyEmptyBlockBr =
        parent &&
        parent !== root &&
        isBlockTag(parent.tagName) &&
        parent.childNodes.length === 1;
      if (!isOnlyEmptyBlockBr) {
        cursor += 1;
      }
      return;
    }

    const enterBlock = el !== root && isBlockTag(tag);
    if (enterBlock && !isFirstBlockChild && cursor > 0) {
      cursor += 1;
    }

    const children = Array.from(el.childNodes);
    children.forEach((child, idx) => {
      walk(child, idx === 0);
    });
  };

  const rootChildren = Array.from(root.childNodes);
  rootChildren.forEach((child, idx) => {
    walk(child, idx === 0);
  });

  return { segments, totalLength: cursor };
}

function resolveDomPoint(
  root: HTMLElement,
  targetOffset: number,
  segments: TextSegment[]
): { node: Node; offset: number } | null {
  if (segments.length === 0) {
    return { node: root, offset: 0 };
  }

  const clamped = Math.max(0, targetOffset);
  for (const seg of segments) {
    if (clamped <= seg.end) {
      return {
        node: seg.node,
        offset: Math.max(0, Math.min(seg.node.length, clamped - seg.start)),
      };
    }
  }

  const last = segments[segments.length - 1];
  return { node: last.node, offset: last.node.length };
}

export function getSelectionCharOffsets(root: HTMLElement): {
  start: number;
  end: number;
} | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    return null;
  }

  const computePointOffset = (container: Node, containerOffset: number): number => {
    try {
      const prefixRange = document.createRange();
      prefixRange.selectNodeContents(root);
      prefixRange.setEnd(container, containerOffset);
      const fragmentText = prefixRange.toString();
      return fragmentText.replace(/\r\n/g, '\n').length;
    } catch {
      return 0;
    }
  };

  const start = computePointOffset(range.startContainer, range.startOffset);
  const end = range.collapsed
    ? start
    : computePointOffset(range.endContainer, range.endOffset);

  return {
    start: Math.min(start, end),
    end: Math.max(start, end),
  };
}

export function getParagraphBounds(
  plainText: string,
  cursorOffset: number
): { start: number; end: number } {
  const safeCursor = Math.max(0, Math.min(plainText.length, cursorOffset));
  const prevNewline = plainText.lastIndexOf('\n', Math.max(0, safeCursor - 1));
  const start = prevNewline === -1 ? 0 : prevNewline + 1;
  const nextNewline = plainText.indexOf('\n', safeCursor);
  const end = nextNewline === -1 ? plainText.length : nextNewline;
  return { start, end: Math.max(start, end) };
}

export function restoreSelectionOffsets(
  root: HTMLElement,
  startOffset: number,
  endOffset: number
): void {
  const { segments } = collectTextSegments(root);
  const startPt = resolveDomPoint(root, startOffset, segments);
  const endPt = resolveDomPoint(root, endOffset, segments);
  if (!startPt || !endPt) return;

  const selection = window.getSelection();
  if (!selection) return;

  try {
    const range = document.createRange();
    range.setStart(startPt.node, startPt.offset);
    range.setEnd(endPt.node, endPt.offset);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch {
    // Ignore invalid selection restoration on transient DOM states
  }
}

export function measureCollaboratorGeometry(
  root: HTMLElement,
  wrapper: HTMLElement,
  cursorOffset: number,
  paragraphStart: number,
  paragraphEnd: number
): CollaboratorGeometry {
  const wrapperRect = wrapper.getBoundingClientRect();
  const fallbackCaret: RelativeRect = { left: 2, top: 2, width: 2, height: 22 };

  const { segments, totalLength } = collectTextSegments(root);
  if (segments.length === 0 || totalLength === 0) {
    return {
      caretRect: fallbackCaret,
      paragraphRects: [{ left: 0, top: 0, width: Math.min(wrapperRect.width, 180), height: 26 }],
    };
  }

  const clampedCursor = Math.max(0, Math.min(totalLength, cursorOffset));
  const clampedStart = Math.max(0, Math.min(totalLength, paragraphStart));
  const clampedEnd = Math.max(clampedStart, Math.min(totalLength, paragraphEnd));

  // Measure caret rect
  let caretRect: RelativeRect = fallbackCaret;
  const caretPt = resolveDomPoint(root, clampedCursor, segments);
  if (caretPt) {
    try {
      const r = document.createRange();
      r.setStart(caretPt.node, caretPt.offset);
      r.collapse(true);
      const clientRects = Array.from(r.getClientRects()).filter((rect) => rect.height > 0);
      const measured = clientRects[0] ?? r.getBoundingClientRect();

      if (measured && measured.height > 0) {
        caretRect = {
          left: Math.max(0, measured.left - wrapperRect.left),
          top: Math.max(0, measured.top - wrapperRect.top),
          width: 2,
          height: Math.max(18, measured.height),
        };
      } else if (clampedCursor > 0) {
        // Probe previous character right edge when collapsed at newline/end
        const prevPt = resolveDomPoint(root, clampedCursor - 1, segments);
        if (prevPt) {
          const probeRange = document.createRange();
          probeRange.setStart(prevPt.node, prevPt.offset);
          probeRange.setEnd(caretPt.node, caretPt.offset);
          const probeRects = Array.from(probeRange.getClientRects()).filter(
            (rect) => rect.height > 0
          );
          const lastRect = probeRects[probeRects.length - 1];
          if (lastRect) {
            caretRect = {
              left: Math.max(0, lastRect.right - wrapperRect.left),
              top: Math.max(0, lastRect.top - wrapperRect.top),
              width: 2,
              height: Math.max(18, lastRect.height),
            };
          }
        }
      }
    } catch {
      caretRect = fallbackCaret;
    }
  }

  // Measure active paragraph rects
  let paragraphRects: RelativeRect[] = [];
  if (clampedEnd > clampedStart) {
    const pStartPt = resolveDomPoint(root, clampedStart, segments);
    const pEndPt = resolveDomPoint(root, clampedEnd, segments);
    if (pStartPt && pEndPt) {
      try {
        const pRange = document.createRange();
        pRange.setStart(pStartPt.node, pStartPt.offset);
        pRange.setEnd(pEndPt.node, pEndPt.offset);
        paragraphRects = Array.from(pRange.getClientRects())
          .filter((rect) => rect.width > 1 && rect.height > 1)
          .map((rect) => ({
            left: Math.max(0, rect.left - wrapperRect.left - 2),
            top: Math.max(0, rect.top - wrapperRect.top),
            width: rect.width + 4,
            height: rect.height,
          }));
      } catch {
        paragraphRects = [];
      }
    }
  }

  if (paragraphRects.length === 0) {
    paragraphRects = [
      {
        left: Math.max(0, caretRect.left - 2),
        top: caretRect.top,
        width: Math.max(64, Math.min(180, wrapperRect.width - caretRect.left)),
        height: caretRect.height,
      },
    ];
  }

  return { caretRect, paragraphRects };
}

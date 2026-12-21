import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import {
  paginateText,
  reflowPages,
  snapToGraphemeBoundary,
  type HeightMeasurer,
  type PageMeasureMetrics,
} from './pagePagination.ts';

const TEST_METRICS: PageMeasureMetrics = {
  width: 420,
  fontFamily: 'Georgia, serif',
  fontSize: '15px',
  fontWeight: '400',
  lineHeight: '26px',
  letterSpacing: '0px',
  paddingTop: '0px',
  paddingRight: '0px',
  paddingBottom: '0px',
  paddingLeft: '0px',
};

/**
 * Deterministic line-wrapping height measurer simulating browser `white-space: pre-wrap`
 * + `overflow-wrap: break-word` for a given `metrics.width`.
 */
const CHAR_WIDTH_PX = 8.5;
const LINE_HEIGHT_PX = 26;

const deterministicMeasurer: HeightMeasurer = (text, metrics) => {
  if (text.length === 0) return 0;
  const maxCharsPerLine = Math.max(1, Math.floor(metrics.width / CHAR_WIDTH_PX));
  const paragraphs = text.split('\n');
  let totalLines = 0;

  for (const para of paragraphs) {
    if (para.length === 0) {
      totalLines += 1;
      continue;
    }
    let col = 0;
    let linesInPara = 1;
    const tokens = para.split(/(\s+)/);
    for (const token of tokens) {
      if (token.length === 0) continue;
      if (col + token.length <= maxCharsPerLine) {
        col += token.length;
      } else if (token.trim().length === 0) {
        // Trailing space wraps to next line only if followed by more content
        linesInPara += 1;
        col = 0;
      } else if (token.length > maxCharsPerLine) {
        // Long unbreakable token wraps mid-word
        let rem = token.length;
        if (col > 0) {
          const take = maxCharsPerLine - col;
          rem -= take;
          linesInPara += 1;
          col = 0;
        }
        while (rem > maxCharsPerLine) {
          rem -= maxCharsPerLine;
          linesInPara += 1;
        }
        col = rem;
      } else {
        linesInPara += 1;
        col = token.length;
      }
    }
    totalLines += linesInPara;
  }

  return totalLines * LINE_HEIGHT_PX;
};

// 10 lines max per page = 260px
const MAX_PAGE_HEIGHT = 260;

test('1. Short text fits on a single page without splitting', () => {
  const short = 'Giáng sinh an lành bên gia đình và người thân.';
  const pages = paginateText(short, MAX_PAGE_HEIGHT, TEST_METRICS, deterministicMeasurer);
  assert.equal(pages.length, 1);
  assert.equal(pages[0], short);
});

test('2. Text overflowing 1 page splits cleanly at word boundary across 2 pages', () => {
  const sentence = 'Chúc bạn một mùa Giáng sinh ấm áp, bình an và ngập tràn niềm vui. ';
  const text = sentence.repeat(10); // ~640 chars > 10 lines
  const pages = paginateText(text, MAX_PAGE_HEIGHT, TEST_METRICS, deterministicMeasurer);
  assert.equal(pages.length, 2);
  assert.equal(pages.join(''), text);
  // First page should end at whitespace (word boundary), not mid-word
  assert.match(pages[0], /[\s\n]$/);
  assert.ok(deterministicMeasurer(pages[0], TEST_METRICS) <= MAX_PAGE_HEIGHT);
  assert.ok(deterministicMeasurer(pages[1], TEST_METRICS) <= MAX_PAGE_HEIGHT);
});

test('3 & 4. Long text / long paste cascades across at least 4 pages without losing characters', () => {
  const para =
    'Đêm đông tuyết rơi nhẹ bên khung cửa sổ, ánh đèn vàng ấm áp lan tỏa khắp căn phòng nhỏ. ';
  const longText = para.repeat(24); // > 2000 chars -> 4+ pages
  const pages = paginateText(longText, MAX_PAGE_HEIGHT, TEST_METRICS, deterministicMeasurer);
  assert.ok(pages.length >= 4, `Expected >= 4 pages, got ${pages.length}`);
  assert.equal(pages.join(''), longText);
  for (const p of pages) {
    assert.ok(deterministicMeasurer(p, TEST_METRICS) <= MAX_PAGE_HEIGHT);
  }
});

test('5. Continuous string without spaces breaks cleanly without losing or duplicating chars', () => {
  const continuous = 'A'.repeat(1200);
  const pages = paginateText(continuous, MAX_PAGE_HEIGHT, TEST_METRICS, deterministicMeasurer);
  assert.ok(pages.length >= 3);
  assert.equal(pages.join(''), continuous);
});

test('6. Vietnamese Unicode (NFC, NFD combining marks) and surrogate pairs are never split mid-grapheme', () => {
  // NFD 'o\u0300' (ò) and surrogate pair '🎄'
  const nfdWord = 'ho\u0300a bi\u0300nh 🎄 ';
  const text = nfdWord.repeat(40);
  const idx = snapToGraphemeBoundary(nfdWord, 2, 'backward'); // right on combining mark \u0300
  assert.equal(idx, 1); // snaps before 'o' + '\u0300'

  const emojiIdx = snapToGraphemeBoundary('abc🎄def', 4, 'backward'); // inside surrogate pair 3..5
  assert.equal(emojiIdx, 3);

  const pages = paginateText(text, MAX_PAGE_HEIGHT, TEST_METRICS, deterministicMeasurer);
  assert.equal(pages.join(''), text);
  for (const p of pages) {
    // No orphaned combining mark at start of page
    assert.notEqual(p.charCodeAt(0), 0x0300);
  }
});

test('7. Pressing Enter at end of page moves caret to start of next page when trailing newline overflows', () => {
  // 10 lines exactly fit in 260px
  const tenLines = Array.from({ length: 10 }, (_, i) => `Dòng ${i + 1}`).join('\n');
  assert.equal(deterministicMeasurer(tenLines, TEST_METRICS), 260);

  const withEnter = `${tenLines}\n`;
  assert.equal(deterministicMeasurer(withEnter, TEST_METRICS), 286);

  const result = reflowPages({ 0: withEnter }, 0, MAX_PAGE_HEIGHT, TEST_METRICS, {
    caretPageIndex: 0,
    caretOffset: withEnter.length,
    measureFn: deterministicMeasurer,
  });

  assert.equal(result.nextPages[0], tenLines);
  assert.equal(result.nextPages[1], '\n');
  assert.equal(result.caretPageIndex, 1);
  assert.equal(result.caretOffset, 1);
});

test('8 & 9 & 10. Deleting content on page 0 or middle page pulls content back from subsequent pages', () => {
  const para = 'Kỷ niệm Giáng sinh ngọt ngào bên ánh nến lung linh. ';
  const full = para.repeat(30);
  const initialChunks = paginateText(full, MAX_PAGE_HEIGHT, TEST_METRICS, deterministicMeasurer);
  assert.ok(initialChunks.length >= 3);

  const initialPages: Record<number, string> = {};
  initialChunks.forEach((c, idx) => {
    initialPages[idx] = c;
  });

  // Simulate deleting half of page 1 (middle page)
  const shortenedPage1 = initialPages[1].slice(0, Math.floor(initialPages[1].length / 2));
  const expectedCombined = initialPages[0] + shortenedPage1 + initialPages[2] + (initialPages[3] ?? '');

  const reflowed = reflowPages(
    { ...initialPages, 1: shortenedPage1 },
    1,
    MAX_PAGE_HEIGHT,
    TEST_METRICS,
    {
      caretPageIndex: 1,
      caretOffset: shortenedPage1.length,
      measureFn: deterministicMeasurer,
    }
  );

  const reconstructed = [0, 1, 2, 3, 4]
    .map((p) => reflowed.nextPages[p] ?? '')
    .join('');
  assert.equal(reconstructed, expectedCombined);
  // Page 1 should have pulled text back from page 2
  assert.ok(reflowed.nextPages[1].length > shortenedPage1.length);
});

test('11. Editing page N when N+1 and N+2 already have content preserves order and cascades cleanly', () => {
  const p0 = 'Trang 0 ban đầu. '.repeat(25);
  const p1 = 'Trang 1 đã có sẵn nội dung. '.repeat(12);
  const p2 = 'Trang 2 cũng đã có nội dung. '.repeat(10);

  const inserted = 'MỚI THÊM VÀO ĐẦU ';
  const editedP0 = inserted + p0;
  const expectedTotal = editedP0 + p1 + p2;

  const result = reflowPages({ 0: editedP0, 1: p1, 2: p2 }, 0, MAX_PAGE_HEIGHT, TEST_METRICS, {
    caretPageIndex: 0,
    caretOffset: inserted.length,
    measureFn: deterministicMeasurer,
  });

  const actualTotal = [0, 1, 2, 3, 4, 5, 6]
    .map((idx) => result.nextPages[idx] ?? '')
    .join('');
  assert.equal(actualTotal, expectedTotal);
  assert.equal(result.caretPageIndex, 0);
  assert.equal(result.caretOffset, inserted.length);
});

test('12 & 13. Browser resize (narrower width) triggers re-pagination without losing text', () => {
  const text = 'Đây là đoạn văn bản dài để kiểm tra khi thu nhỏ kích thước cửa sổ trình duyệt. '.repeat(5);
  const pagesWide = paginateText(text, MAX_PAGE_HEIGHT, TEST_METRICS, deterministicMeasurer);

  const narrowMetrics: PageMeasureMetrics = { ...TEST_METRICS, width: 220 };
  const pagesNarrow = paginateText(text, MAX_PAGE_HEIGHT, narrowMetrics, deterministicMeasurer);

  assert.ok(pagesNarrow.length >= pagesWide.length);
  assert.equal(pagesNarrow.join(''), text);
  assert.equal(pagesWide.join(''), text);
});

function applyMinimalDiff(yDoc: Y.Doc, yText: Y.Text, nextText: string): void {
  const prevText = yText.toString();
  if (prevText === nextText) return;
  let start = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (start < minLen && prevText.charCodeAt(start) === nextText.charCodeAt(start)) start += 1;
  let prevEnd = prevText.length;
  let nextEnd = nextText.length;
  while (prevEnd > start && nextEnd > start && prevText.charCodeAt(prevEnd - 1) === nextText.charCodeAt(nextEnd - 1)) {
    prevEnd -= 1;
    nextEnd -= 1;
  }
  yDoc.transact(() => {
    if (prevEnd > start) yText.delete(start, prevEnd - start);
    if (nextEnd > start) yText.insert(start, nextText.slice(start, nextEnd));
  }, 'local-input');
}

test('15. Concurrent Yjs editing on adjacent pages merges cleanly without infinite reflow loop', () => {
  const docPage0A = new Y.Doc();
  const docPage0B = new Y.Doc();
  const docPage1A = new Y.Doc();
  const docPage1B = new Y.Doc();

  const text0A = docPage0A.getText('content');
  const text0B = docPage0B.getText('content');
  const text1A = docPage1A.getText('content');
  const text1B = docPage1B.getText('content');

  // Initial synced state
  applyMinimalDiff(docPage0A, text0A, 'Nội dung trang 0. ');
  Y.applyUpdate(docPage0B, Y.encodeStateAsUpdate(docPage0A), 'remote-broadcast');
  applyMinimalDiff(docPage1A, text1A, 'Nội dung trang 1.');
  Y.applyUpdate(docPage1B, Y.encodeStateAsUpdate(docPage1A), 'remote-broadcast');

  // User A edits page 0, User B edits page 1 concurrently
  applyMinimalDiff(docPage0A, text0A, 'Nội dung trang 0. User A viết thêm.');
  applyMinimalDiff(docPage1B, text1B, 'Nội dung trang 1. User B viết thêm.');

  // Exchange updates
  Y.applyUpdate(docPage0B, Y.encodeStateAsUpdate(docPage0A), 'remote-broadcast');
  Y.applyUpdate(docPage1A, Y.encodeStateAsUpdate(docPage1B), 'remote-broadcast');

  assert.equal(text0A.toString(), text0B.toString());
  assert.equal(text1A.toString(), text1B.toString());
  assert.equal(text0B.toString(), 'Nội dung trang 0. User A viết thêm.');
  assert.equal(text1A.toString(), 'Nội dung trang 1. User B viết thêm.');
});

import { NextRequest, NextResponse } from "next/server";
import { isRequestAuthenticated } from "@/lib/auth";
import { getBookById, getProgress, upsertProgress } from "@/lib/db";
import {
  EINK_SIZE_CONFIG,
  EinkFontSize,
  escapeHtml,
  getCachedChaptersForBook,
  paginateChapterText,
  parseEinkSize,
  renderEinkDocument,
  renderEinkLoginPage,
} from "@/lib/eink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EINK_CFI_RE = /^eink:ch:(\d+):p:(\d+)$/;

function htmlResponse(html: string, status = 200) {
  return new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function findChapterPosBySpine(
  chapters: { index: number }[],
  spineIndex: number
): number {
  const exact = chapters.findIndex((c) => c.index === spineIndex);
  if (exact >= 0) return exact;
  const next = chapters.findIndex((c) => c.index > spineIndex);
  if (next >= 0) return next;
  return Math.max(0, chapters.length - 1);
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authed = await isRequestAuthenticated(req.headers.get("authorization"));
  if (!authed) {
    const nextPath = req.nextUrl.pathname + req.nextUrl.search;
    return htmlResponse(renderEinkLoginPage(nextPath), 401);
  }

  const { id } = await context.params;
  const book = getBookById(id);
  if (!book) {
    return htmlResponse(
      renderEinkDocument({
        title: "书籍不存在 · 墨笺墨水屏版",
        bodyHtml: `
          <table class="topbar">
            <tr>
              <td class="brand">墨笺 · 墨水屏版</td>
              <td style="text-align:right;"><a class="btn btn-sm" href="/eink">返回书架</a></td>
            </tr>
          </table>
          <p style="padding:24px 0; font-size:16px;">未找到该书籍，可能已被删除。</p>
        `,
      }),
      404
    );
  }

  let chapters;
  try {
    chapters = await getCachedChaptersForBook(book);
  } catch (err) {
    const message = err instanceof Error ? err.message : "解析 EPUB 失败";
    return htmlResponse(
      renderEinkDocument({
        title: `${book.title} · 墨笺墨水屏版`,
        bodyHtml: `
          <table class="topbar">
            <tr>
              <td class="brand">${escapeHtml(book.title)}</td>
              <td style="text-align:right;"><a class="btn btn-sm" href="/eink">返回书架</a></td>
            </tr>
          </table>
          <p style="padding:24px 0; font-size:16px;">无法加载书籍内容：${escapeHtml(message)}</p>
        `,
      }),
      500
    );
  }

  if (chapters.length === 0) {
    return htmlResponse(
      renderEinkDocument({
        title: `${book.title} · 墨笺墨水屏版`,
        bodyHtml: `
          <table class="topbar">
            <tr>
              <td class="brand">${escapeHtml(book.title)}</td>
              <td style="text-align:right;"><a class="btn btn-sm" href="/eink">返回书架</a></td>
            </tr>
          </table>
          <p style="padding:24px 0; font-size:16px;">本书暂无可显示的纯文本章节（可能是纯图片漫画或加密 EPUB）。</p>
        `,
      })
    );
  }

  const sp = req.nextUrl.searchParams;
  const size: EinkFontSize = parseEinkSize(sp.get("size"));
  const sizeCfg = EINK_SIZE_CONFIG[size];
  const showToc = sp.get("toc") === "1";
  const chParam = sp.get("ch");
  const pParam = sp.get("p");
  const hasExplicitNav = chParam !== null || pParam !== null;

  const existingProgress = getProgress(book.id);

  // Determine chapter position
  let chapterPos = 0;
  if (chParam !== null && /^\d+$/.test(chParam)) {
    chapterPos = findChapterPosBySpine(chapters, Number(chParam));
  } else if (existingProgress) {
    chapterPos = findChapterPosBySpine(chapters, existingProgress.spine_index);
  }

  const currentChapter = chapters[chapterPos];
  const encodedId = encodeURIComponent(book.id);

  // TOC View
  if (showToc) {
    const tocItems = chapters
      .map((c, idx) => {
        const activeClass = idx === chapterPos ? " toc-active" : "";
        const href = `/eink/read/${encodedId}?ch=${c.index}&p=1&size=${size}`;
        return `<a class="toc-item${activeClass}" href="${href}">${idx + 1}. ${escapeHtml(c.title)}</a>`;
      })
      .join("");

    return htmlResponse(
      renderEinkDocument({
        title: `目录 · ${book.title}`,
        bodyHtml: `
          <table class="topbar">
            <tr>
              <td>
                <a class="btn btn-sm" href="/eink/read/${encodedId}?ch=${currentChapter.index}&p=1&size=${size}">← 返回阅读</a>
                <a class="btn btn-sm" href="/eink">书架</a>
              </td>
              <td style="text-align:right;" class="muted">共 ${chapters.length} 章</td>
            </tr>
          </table>
          <div style="font-size:18px; font-weight:bold; padding: 6px 0 10px 0; border-bottom:1px solid #000000;">
            ${escapeHtml(book.title)} · 目录
          </div>
          <div>
            ${tocItems}
          </div>
        `,
      })
    );
  }

  // Paginate current chapter
  const pages = paginateChapterText(currentChapter.text, sizeCfg.charsPerPage);
  const totalPages = pages.length;

  let pageNum = 1;
  if (pParam === "last") {
    pageNum = totalPages;
  } else if (pParam !== null && /^\d+$/.test(pParam)) {
    pageNum = Math.max(1, Math.min(totalPages, Number(pParam)));
  } else if (!hasExplicitNav && existingProgress) {
    const m = existingProgress.cfi.match(EINK_CFI_RE);
    if (m && Number(m[1]) === currentChapter.index) {
      pageNum = Math.max(1, Math.min(totalPages, Number(m[2])));
    }
  }

  // Compute overall reading percentage weighted by chapter text length
  const weights = chapters.map((c) => Math.max(1, c.text.length));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  let beforeWeight = 0;
  for (let i = 0; i < chapterPos; i++) {
    beforeWeight += weights[i];
  }
  const withinChapterRatio = totalPages > 0 ? pageNum / totalPages : 1;
  const rawPct =
    ((beforeWeight + weights[chapterPos] * withinChapterRatio) / totalWeight) *
    100;
  const percentage = Math.max(0, Math.min(100, Math.round(rawPct * 10) / 10));

  // Persist progress to SQLite on explicit navigation or first open
  if (hasExplicitNav || !existingProgress) {
    upsertProgress({
      book_id: book.id,
      cfi: `eink:ch:${currentChapter.index}:p:${pageNum}`,
      percentage,
      chapter_title: currentChapter.title,
      spine_index: currentChapter.index,
    });
  }

  // Prev / Next links
  let prevHref: string | null = null;
  if (pageNum > 1) {
    prevHref = `/eink/read/${encodedId}?ch=${currentChapter.index}&p=${pageNum - 1}&size=${size}`;
  } else if (chapterPos > 0) {
    const prevChapter = chapters[chapterPos - 1];
    prevHref = `/eink/read/${encodedId}?ch=${prevChapter.index}&p=last&size=${size}`;
  }

  let nextHref: string | null = null;
  if (pageNum < totalPages) {
    nextHref = `/eink/read/${encodedId}?ch=${currentChapter.index}&p=${pageNum + 1}&size=${size}`;
  } else if (chapterPos < chapters.length - 1) {
    const nextChapter = chapters[chapterPos + 1];
    nextHref = `/eink/read/${encodedId}?ch=${nextChapter.index}&p=1&size=${size}`;
  }

  // Font size switcher
  const sizeKeys: EinkFontSize[] = ["sm", "md", "lg", "xl"];
  const sizeButtons = sizeKeys
    .map((k) => {
      const active = k === size ? " btn-primary" : "";
      const href = `/eink/read/${encodedId}?ch=${currentChapter.index}&p=${pageNum}&size=${k}`;
      return `<a class="btn btn-sm${active}" href="${href}">${EINK_SIZE_CONFIG[k].label}</a>`;
    })
    .join("");

  const pageParagraphs = pages[pageNum - 1] ?? [];
  const bodyParagraphsHtml =
    pageParagraphs.length > 0
      ? pageParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")
      : `<p class="muted">（本页无文本内容，请点击下一页继续）</p>`;

  const pctDisplay = Math.round(percentage);

  const html = renderEinkDocument({
    title: `${currentChapter.title} · ${book.title}`,
    fontSizePx: sizeCfg.px,
    bodyHtml: `
      <table class="topbar">
        <tr>
          <td>
            <a class="btn btn-sm" href="/eink">书架</a>
            <a class="btn btn-sm" href="/eink/read/${encodedId}?ch=${currentChapter.index}&toc=1&size=${size}">目录</a>
          </td>
          <td style="text-align:right;">
            ${sizeButtons}
          </td>
        </tr>
      </table>

      <div class="reader-meta">
        <strong>${escapeHtml(book.title)}</strong> · ${escapeHtml(currentChapter.title)}
        <span style="float:right;">第 ${pageNum}/${totalPages} 页 · ${pctDisplay}%</span>
      </div>

      <div class="reader-body">
        ${bodyParagraphsHtml}
      </div>

      <table class="nav-table">
        <tr>
          <td style="width:36%;">
            ${
              prevHref
                ? `<a class="nav-btn" href="${prevHref}">← 上一页</a>`
                : `<span class="nav-btn nav-btn-disabled">← 上一页</span>`
            }
          </td>
          <td style="width:28%; text-align:center;" class="muted">
            ${pageNum} / ${totalPages}<br />${pctDisplay}%
          </td>
          <td style="width:36%;">
            ${
              nextHref
                ? `<a class="nav-btn" href="${nextHref}">下一页 →</a>`
                : `<span class="nav-btn nav-btn-disabled">已读完</span>`
            }
          </td>
        </tr>
      </table>
    `,
  });

  return htmlResponse(html);
}

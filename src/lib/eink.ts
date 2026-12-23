import fs from "node:fs";
import path from "node:path";
import { BOOKS_DIR } from "./db";
import { extractEpubChapters } from "./epub-parser";
import { Book, EpubChapter } from "./types";

// Lightweight in-memory chapter cache (max 6 books) so Kindle page turns don't re-unzip the EPUB
const MAX_CACHED_BOOKS = 6;
declare global {
  // eslint-disable-next-line no-var
  var __einkChapterCache: Map<string, { mtimeMs: number; chapters: EpubChapter[] }> | undefined;
}

function getChapterCache() {
  if (!global.__einkChapterCache) {
    global.__einkChapterCache = new Map();
  }
  return global.__einkChapterCache;
}

export async function getCachedChaptersForBook(book: Book): Promise<EpubChapter[]> {
  const filePath = path.join(BOOKS_DIR, path.basename(book.file_path));
  if (!fs.existsSync(filePath)) {
    throw new Error("EPUB 文件丢失");
  }
  const stat = fs.statSync(filePath);
  const cache = getChapterCache();
  const cached = cache.get(book.id);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    cache.delete(book.id);
    cache.set(book.id, cached);
    return cached.chapters;
  }

  const chapters = await extractEpubChapters(filePath);
  if (cache.size >= MAX_CACHED_BOOKS) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(book.id, { mtimeMs: stat.mtimeMs, chapters });
  return chapters;
}

export type EinkFontSize = "sm" | "md" | "lg" | "xl";

export const EINK_SIZE_CONFIG: Record<
  EinkFontSize,
  { label: string; px: number; charsPerPage: number }
> = {
  sm: { label: "小", px: 16, charsPerPage: 1100 },
  md: { label: "中", px: 19, charsPerPage: 850 },
  lg: { label: "大", px: 23, charsPerPage: 620 },
  xl: { label: "特大", px: 27, charsPerPage: 450 },
};

export function parseEinkSize(raw: string | null): EinkFontSize {
  if (raw === "sm" || raw === "md" || raw === "lg" || raw === "xl") return raw;
  return "md";
}

/**
 * Splits chapter plain text into clean pages of paragraphs for e-ink displays.
 * Keeps paragraphs intact unless a single paragraph exceeds charsPerPage.
 */
export function paginateChapterText(
  text: string,
  charsPerPage: number
): string[][] {
  const paragraphs = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) {
    return [[]];
  }

  const pages: string[][] = [];
  let currentPage: string[] = [];
  let currentLen = 0;

  for (const para of paragraphs) {
    if (para.length > charsPerPage) {
      if (currentPage.length > 0) {
        pages.push(currentPage);
        currentPage = [];
        currentLen = 0;
      }
      // Split overly long paragraph by sentence boundaries
      const sentences = para
        .split(/(?<=[。！？；…!?;])\s*/)
        .filter(Boolean);
      let buf = "";
      for (const s of sentences) {
        if (buf.length + s.length > charsPerPage && buf.length > 0) {
          pages.push([buf]);
          buf = s;
        } else {
          buf += s;
        }
        while (buf.length > charsPerPage) {
          pages.push([buf.slice(0, charsPerPage)]);
          buf = buf.slice(charsPerPage);
        }
      }
      if (buf) {
        currentPage.push(buf);
        currentLen = buf.length;
      }
      continue;
    }

    if (currentLen + para.length > charsPerPage && currentPage.length > 0) {
      pages.push(currentPage);
      currentPage = [para];
      currentLen = para.length;
    } else {
      currentPage.push(para);
      currentLen += para.length + 20; // account for paragraph spacing
    }
  }

  if (currentPage.length > 0) {
    pages.push(currentPage);
  }

  return pages.length > 0 ? pages : [[]];
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Classic CSS2.1/CSS3 high-contrast stylesheet compatible with Kindle Paperwhite 4
 * (older WebKit) and all e-ink browsers. Zero @layer, oklch(), grid, or animations.
 */
export function renderEinkDocument(params: {
  title: string;
  bodyHtml: string;
  fontSizePx?: number;
}): string {
  const fontSize = params.fontSizePx ?? 18;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.title)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif;
      -webkit-text-size-adjust: 100%;
    }
    a {
      color: #000000;
      text-decoration: none;
    }
    .wrap {
      max-width: 720px;
      margin: 0 auto;
      padding: 10px 14px 16px 14px;
    }
    .topbar {
      width: 100%;
      border-collapse: collapse;
      border-bottom: 2px solid #000000;
      margin-bottom: 12px;
    }
    .topbar td {
      padding: 8px 4px;
      vertical-align: middle;
    }
    .brand {
      font-size: 20px;
      font-weight: bold;
    }
    .btn {
      display: inline-block;
      padding: 7px 12px;
      border: 1px solid #000000;
      background: #ffffff;
      color: #000000;
      font-size: 15px;
      font-family: sans-serif;
      text-align: center;
      margin-right: 4px;
    }
    .btn-primary {
      background: #000000;
      color: #ffffff;
      font-weight: bold;
    }
    .btn-disabled {
      border-color: #999999;
      color: #999999;
    }
    .btn-sm {
      padding: 4px 9px;
      font-size: 13px;
    }
    .input {
      padding: 8px 10px;
      border: 1px solid #000000;
      font-size: 16px;
      background: #ffffff;
      color: #000000;
    }
    .muted {
      color: #444444;
      font-size: 13px;
      font-family: sans-serif;
    }
    .book-row {
      display: block;
      padding: 12px 6px;
      border-bottom: 1px solid #cccccc;
    }
    .book-title {
      font-size: 18px;
      font-weight: bold;
      margin-bottom: 4px;
    }
    .reader-meta {
      font-size: 13px;
      font-family: sans-serif;
      color: #333333;
      padding: 4px 0 8px 0;
      border-bottom: 1px solid #cccccc;
      margin-bottom: 14px;
    }
    .reader-body {
      font-size: ${fontSize}px;
      line-height: 1.75;
      min-height: 62vh;
      word-wrap: break-word;
    }
    .reader-body p {
      margin: 0 0 0.85em 0;
      text-indent: 2em;
    }
    .nav-table {
      width: 100%;
      border-collapse: collapse;
      border-top: 2px solid #000000;
      margin-top: 16px;
    }
    .nav-table td {
      padding: 10px 4px;
      vertical-align: middle;
    }
    .nav-btn {
      display: block;
      width: 100%;
      padding: 12px 8px;
      border: 2px solid #000000;
      background: #ffffff;
      color: #000000;
      font-size: 16px;
      font-weight: bold;
      font-family: sans-serif;
      text-align: center;
    }
    .nav-btn-disabled {
      border-color: #aaaaaa;
      color: #aaaaaa;
    }
    .toc-item {
      display: block;
      padding: 11px 6px;
      border-bottom: 1px solid #cccccc;
      font-size: 16px;
    }
    .toc-active {
      font-weight: bold;
      background: #eeeeee;
    }
    .size-bar {
      padding: 6px 0;
      font-family: sans-serif;
      font-size: 13px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    ${params.bodyHtml}
  </div>
</body>
</html>`;
}

export function renderEinkLoginPage(nextPath: string, errorMsg?: string): string {
  return renderEinkDocument({
    title: "解锁书库 · 墨笺墨水屏版",
    bodyHtml: `
      <table class="topbar">
        <tr>
          <td class="brand">墨笺阅读 · 墨水屏版</td>
        </tr>
      </table>
      <div style="padding: 20px 0;">
        <p style="font-size:16px; margin-bottom:14px;">此书库已开启访问密码保护，请输入密码：</p>
        ${errorMsg ? `<p style="font-weight:bold; border:1px solid #000; padding:8px; margin-bottom:12px;">${escapeHtml(errorMsg)}</p>` : ""}
        <form method="POST" action="/eink/login">
          <input type="hidden" name="next" value="${escapeHtml(nextPath)}" />
          <div style="margin-bottom:12px;">
            <input type="password" name="password" class="input" style="width:100%;" placeholder="输入访问密码" />
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%; padding:12px;">解锁书库</button>
        </form>
      </div>
    `,
  });
}

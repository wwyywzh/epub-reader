import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { requireAuth } from "@/lib/api-guard";
import { BOOKS_DIR, getBookById } from "@/lib/db";
import { extractEpubChapters } from "@/lib/epub-parser";

export const runtime = "nodejs";

/**
 * Splits chapter text into natural, speakable chunks (~60-180 chars)
 * aligned to paragraph and sentence boundaries.
 */
function splitIntoTtsChunks(rawText: string, maxLen = 170): string[] {
  const paragraphs = rawText
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= maxLen) {
      chunks.push(para);
      continue;
    }

    // Split on Chinese & English sentence delimiters while keeping punctuation
    const sentences = para
      .split(/(?<=[。！？；…!?;])\s*/)
      .map((s) => s.trim())
      .filter(Boolean);

    let buf = "";
    for (const sentence of sentences) {
      if (sentence.length > maxLen) {
        if (buf) {
          chunks.push(buf);
          buf = "";
        }
        // Further split overly long sentences on commas or fixed length
        const subParts = sentence.split(/(?<=[，,、：:])\s*/).filter(Boolean);
        let subBuf = "";
        for (const part of subParts) {
          if ((subBuf + part).length <= maxLen) {
            subBuf += part;
          } else {
            if (subBuf) chunks.push(subBuf);
            if (part.length > maxLen) {
              for (let i = 0; i < part.length; i += maxLen) {
                chunks.push(part.slice(i, i + maxLen));
              }
              subBuf = "";
            } else {
              subBuf = part;
            }
          }
        }
        if (subBuf) chunks.push(subBuf);
        continue;
      }

      if ((buf ? buf.length + 1 : 0) + sentence.length <= maxLen) {
        buf = buf ? `${buf} ${sentence}` : sentence;
      } else {
        if (buf) chunks.push(buf);
        buf = sentence;
      }
    }
    if (buf) chunks.push(buf);
  }

  return chunks;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  const book = getBookById(id);
  if (!book) {
    return NextResponse.json({ error: "书籍不存在" }, { status: 404 });
  }

  const filePath = path.join(BOOKS_DIR, path.basename(book.file_path));
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "EPUB 文件丢失" }, { status: 404 });
  }

  const spineParam = Number(req.nextUrl.searchParams.get("spineIndex") ?? "0");
  const spineIndex = Number.isFinite(spineParam)
    ? Math.max(0, Math.floor(spineParam))
    : 0;

  const chapters = await extractEpubChapters(filePath);
  if (chapters.length === 0) {
    return NextResponse.json({ error: "未能提取书籍章节内容" }, { status: 404 });
  }

  let pos = chapters.findIndex((c) => c.index === spineIndex);
  if (pos === -1) pos = chapters.findIndex((c) => c.index > spineIndex);
  if (pos === -1) pos = chapters.length - 1;
  const current = chapters[pos];
  const chunks = splitIntoTtsChunks(current.text);

  return NextResponse.json({
    spineIndex: current.index,
    totalChapters: chapters.length,
    title: current.title,
    href: current.href,
    prevHref: pos > 0 ? chapters[pos - 1].href : null,
    prevSpineIndex: pos > 0 ? chapters[pos - 1].index : null,
    nextHref: pos < chapters.length - 1 ? chapters[pos + 1].href : null,
    nextSpineIndex:
      pos < chapters.length - 1 ? chapters[pos + 1].index : null,
    chunks,
  });
}

import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { requireAuth } from "@/lib/api-guard";
import {
  BOOKS_DIR,
  COVERS_DIR,
  getOpdsSourceById,
  insertBook,
} from "@/lib/db";
import { parseEpubMetadata } from "@/lib/epub-parser";
import { assertHttpUrl, buildScopedOpdsHeaders } from "@/lib/opds";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  const sourceId = typeof body?.sourceId === "string" ? body.sourceId : "";
  const fallbackTitle =
    typeof body?.title === "string" && body.title.trim()
      ? body.title.trim()
      : "OPDS 导入书籍";
  const fallbackAuthor =
    typeof body?.author === "string" ? body.author.trim() : "";

  if (!url) {
    return NextResponse.json({ error: "缺少 EPUB 下载链接" }, { status: 400 });
  }

  try {
    assertHttpUrl(url);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "无效地址" },
      { status: 400 }
    );
  }

  const source = sourceId ? getOpdsSourceById(sourceId) : null;
  const headers = buildScopedOpdsHeaders(url, source);

  try {
    const upstream = await fetch(url, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(60000),
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `下载 EPUB 失败 (${upstream.status})` },
        { status: 502 }
      );
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.length === 0) {
      return NextResponse.json({ error: "下载到的文件为空" }, { status: 502 });
    }

    const meta = await parseEpubMetadata(buffer, fallbackTitle);

    const id = crypto.randomUUID();
    const epubFilename = `${id}.epub`;
    fs.mkdirSync(BOOKS_DIR, { recursive: true });
    fs.writeFileSync(path.join(BOOKS_DIR, epubFilename), buffer);

    let coverFilename: string | null = null;
    if (meta.coverBuffer && meta.coverExt) {
      fs.mkdirSync(COVERS_DIR, { recursive: true });
      coverFilename = `${id}.${meta.coverExt}`;
      fs.writeFileSync(path.join(COVERS_DIR, coverFilename), meta.coverBuffer);
    }

    const book = insertBook({
      id,
      title: meta.title || fallbackTitle,
      author:
        meta.author && meta.author !== "未知作者"
          ? meta.author
          : fallbackAuthor || "未知作者",
      description: meta.description,
      language: meta.language,
      file_path: epubFilename,
      cover_path: coverFilename,
      file_size: buffer.length,
    });

    return NextResponse.json({ book }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "从 OPDS 导入失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

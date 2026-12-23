import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { requireAuth } from "@/lib/api-guard";
import { BOOKS_DIR, COVERS_DIR, insertBook, listBooks } from "@/lib/db";
import { parseEpubMetadata } from "@/lib/epub-parser";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const books = listBooks();
  return NextResponse.json({ books });
}

export async function POST(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "请选择一个 .epub 文件" }, { status: 400 });
    }

    const originalName = file.name || "untitled.epub";
    if (!originalName.toLowerCase().endsWith(".epub")) {
      return NextResponse.json({ error: "仅支持 .epub 格式文件" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length === 0) {
      return NextResponse.json({ error: "上传的文件为空" }, { status: 400 });
    }

    const fallbackTitle = originalName.replace(/\.epub$/i, "");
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
      title: meta.title,
      author: meta.author,
      description: meta.description,
      language: meta.language,
      file_path: epubFilename,
      cover_path: coverFilename,
      file_size: buffer.length,
    });

    return NextResponse.json({ book }, { status: 201 });
  } catch (err) {
    console.error("Failed to upload EPUB:", err);
    const message = err instanceof Error ? err.message : "上传解析 EPUB 失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

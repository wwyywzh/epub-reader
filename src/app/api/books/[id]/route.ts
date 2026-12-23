import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import {
  deleteBook,
  getBookById,
  getProgress,
  listBookmarks,
  listHighlights,
  touchBookOpened,
} from "@/lib/db";

export const runtime = "nodejs";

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

  touchBookOpened(id);
  const progress = getProgress(id);
  const bookmarks = listBookmarks(id);
  const highlights = listHighlights(id);

  return NextResponse.json({ book, progress, bookmarks, highlights });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  const ok = deleteBook(id);
  if (!ok) {
    return NextResponse.json({ error: "书籍不存在" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

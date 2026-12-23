import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import {
  createBookmark,
  deleteBookmark,
  getBookById,
  listBookmarks,
} from "@/lib/db";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  const bookmarks = listBookmarks(id);
  return NextResponse.json({ bookmarks });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  if (!getBookById(id)) {
    return NextResponse.json({ error: "书籍不存在" }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body.cfi !== "string") {
    return NextResponse.json({ error: "缺少 CFI" }, { status: 400 });
  }

  const bookmark = createBookmark({
    book_id: id,
    cfi: body.cfi,
    label: typeof body.label === "string" && body.label.trim() ? body.label.trim() : "书签",
    percentage: typeof body.percentage === "number" ? body.percentage : 0,
  });

  return NextResponse.json({ bookmark }, { status: 201 });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  const bookmarkId = req.nextUrl.searchParams.get("bookmarkId");
  if (!bookmarkId) {
    return NextResponse.json({ error: "缺少 bookmarkId" }, { status: 400 });
  }
  const ok = deleteBookmark(bookmarkId, id);
  if (!ok) {
    return NextResponse.json({ error: "书签不存在" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

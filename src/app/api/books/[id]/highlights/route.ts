import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import {
  createHighlight,
  deleteHighlight,
  getBookById,
  listHighlights,
  updateHighlight,
} from "@/lib/db";
import { HighlightColor } from "@/lib/types";

export const runtime = "nodejs";

const VALID_COLORS = new Set<HighlightColor>(["yellow", "green", "blue", "pink"]);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  const highlights = listHighlights(id);
  return NextResponse.json({ highlights });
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
  if (!body || typeof body.cfi_range !== "string" || typeof body.text !== "string") {
    return NextResponse.json({ error: "缺少划线内容或定位" }, { status: 400 });
  }

  const color: HighlightColor = VALID_COLORS.has(body.color)
    ? body.color
    : "yellow";

  const highlight = createHighlight({
    book_id: id,
    cfi_range: body.cfi_range,
    text: body.text.trim(),
    note: typeof body.note === "string" ? body.note : "",
    color,
    chapter_title:
      typeof body.chapter_title === "string" ? body.chapter_title : "",
  });

  return NextResponse.json({ highlight }, { status: 201 });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body.id !== "string") {
    return NextResponse.json({ error: "缺少划线 ID" }, { status: 400 });
  }

  const patch: { note?: string; color?: HighlightColor } = {};
  if (typeof body.note === "string") patch.note = body.note;
  if (VALID_COLORS.has(body.color)) patch.color = body.color;

  const highlight = updateHighlight(body.id, id, patch);
  if (!highlight) {
    return NextResponse.json({ error: "划线不存在" }, { status: 404 });
  }
  return NextResponse.json({ highlight });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  const highlightId = req.nextUrl.searchParams.get("highlightId");
  if (!highlightId) {
    return NextResponse.json({ error: "缺少 highlightId" }, { status: 400 });
  }
  const ok = deleteHighlight(highlightId, id);
  if (!ok) {
    return NextResponse.json({ error: "划线不存在" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

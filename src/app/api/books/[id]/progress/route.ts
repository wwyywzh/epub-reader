import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import { getBookById, getProgress, upsertProgress } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const { id } = await context.params;
  const progress = getProgress(id);
  return NextResponse.json({ progress });
}

export async function PUT(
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
  if (!body || typeof body.cfi !== "string" || !body.cfi.trim()) {
    return NextResponse.json({ error: "缺少有效的 CFI 定位信息" }, { status: 400 });
  }

  const percentage =
    typeof body.percentage === "number" && Number.isFinite(body.percentage)
      ? body.percentage
      : 0;
  const chapterTitle =
    typeof body.chapter_title === "string" ? body.chapter_title : "";
  const spineIndex =
    typeof body.spine_index === "number" && Number.isFinite(body.spine_index)
      ? Math.max(0, Math.floor(body.spine_index))
      : 0;
  const updatedAt =
    typeof body.updated_at === "number" && Number.isFinite(body.updated_at)
      ? body.updated_at
      : Date.now();

  const existing = getProgress(id);
  // Only overwrite if incoming timestamp is newer (or force=true)
  if (existing && !body.force && updatedAt < existing.updated_at) {
    return NextResponse.json({ progress: existing, skipped: true });
  }

  const progress = upsertProgress({
    book_id: id,
    cfi: body.cfi,
    percentage,
    chapter_title: chapterTitle,
    spine_index: spineIndex,
    updated_at: updatedAt,
  });

  return NextResponse.json({ progress });
}

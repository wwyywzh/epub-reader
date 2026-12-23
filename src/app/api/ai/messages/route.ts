import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import { clearAiMessages, listAiMessages } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const bookId = req.nextUrl.searchParams.get("bookId");
  if (!bookId) {
    return NextResponse.json({ error: "缺少 bookId" }, { status: 400 });
  }

  const messages = listAiMessages(bookId);
  return NextResponse.json({ messages });
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const bookId = req.nextUrl.searchParams.get("bookId");
  if (!bookId) {
    return NextResponse.json({ error: "缺少 bookId" }, { status: 400 });
  }

  clearAiMessages(bookId);
  return NextResponse.json({ ok: true });
}

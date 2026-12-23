import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { requireAuth } from "@/lib/api-guard";
import { COVERS_DIR, getBookById } from "@/lib/db";

export const runtime = "nodejs";

const MIME_MAP: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(req, { basicRealm: "InkLeaf OPDS" });
  if (denied) return denied;

  const { id } = await context.params;
  const book = getBookById(id);
  if (!book || !book.cover_path) {
    return NextResponse.json({ error: "无封面" }, { status: 404 });
  }

  const filePath = path.join(COVERS_DIR, path.basename(book.cover_path));
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "封面文件不存在" }, { status: 404 });
  }

  const ext = path.extname(filePath).toLowerCase();
  const buffer = fs.readFileSync(filePath);
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": MIME_MAP[ext] || "image/jpeg",
      "Cache-Control": "private, max-age=604800",
    },
  });
}

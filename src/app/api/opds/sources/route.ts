import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import {
  createOpdsSource,
  deleteOpdsSource,
  listOpdsSources,
} from "@/lib/db";
import { OpdsSource, OpdsSourcePublic } from "@/lib/types";

export const runtime = "nodejs";

function toPublic(src: OpdsSource): OpdsSourcePublic {
  return {
    id: src.id,
    name: src.name,
    url: src.url,
    username: src.username,
    hasPassword: src.password.length > 0,
    created_at: src.created_at,
  };
}

export async function GET(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const sources = listOpdsSources().map(toPublic);
  return NextResponse.json({ sources });
}

export async function POST(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const url = typeof body?.url === "string" ? body.url.trim() : "";

  if (!name || !url) {
    return NextResponse.json(
      { error: "请填写书源名称和 OPDS 地址" },
      { status: 400 }
    );
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("invalid protocol");
    }
  } catch {
    return NextResponse.json(
      { error: "请输入有效的 http:// 或 https:// 地址" },
      { status: 400 }
    );
  }

  const created = createOpdsSource({
    name,
    url,
    username: typeof body.username === "string" ? body.username : "",
    password: typeof body.password === "string" ? body.password : "",
  });

  return NextResponse.json({ source: toPublic(created) }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "缺少书源 ID" }, { status: 400 });
  }
  const ok = deleteOpdsSource(id);
  if (!ok) {
    return NextResponse.json({ error: "书源不存在" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

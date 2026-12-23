import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import { getOpdsSourceById } from "@/lib/db";
import { assertHttpUrl, buildScopedOpdsHeaders } from "@/lib/opds";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const url = req.nextUrl.searchParams.get("url");
  const sourceId = req.nextUrl.searchParams.get("sourceId");
  if (!url) {
    return NextResponse.json({ error: "缺少封面地址" }, { status: 400 });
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
      signal: AbortSignal.timeout(12000),
    });
    if (!upstream.ok) {
      return new NextResponse(null, { status: upstream.status });
    }
    const contentType = upstream.headers.get("content-type") || "image/jpeg";
    const buf = Buffer.from(await upstream.arrayBuffer());
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}

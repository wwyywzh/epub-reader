import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import { getOpdsSourceById } from "@/lib/db";
import { fetchAndParseOpdsFeed, resolveOpdsSearchUrl } from "@/lib/opds";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const sourceId = typeof body?.sourceId === "string" ? body.sourceId : "";
  const explicitUrl = typeof body?.url === "string" ? body.url.trim() : "";
  const searchQuery = typeof body?.query === "string" ? body.query.trim() : "";
  const searchHref =
    typeof body?.searchUrl === "string" ? body.searchUrl.trim() : "";

  const source = sourceId ? getOpdsSourceById(sourceId) : null;
  let targetUrl = explicitUrl || source?.url || "";

  if (!targetUrl && !searchHref) {
    return NextResponse.json({ error: "缺少目标 OPDS 地址" }, { status: 400 });
  }

  const auth = source
    ? { username: source.username, password: source.password }
    : undefined;

  try {
    if (searchQuery && searchHref) {
      targetUrl = await resolveOpdsSearchUrl(searchHref, searchQuery, auth);
    }

    const feed = await fetchAndParseOpdsFeed(targetUrl, auth);
    return NextResponse.json({ feed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "加载 OPDS 目录失败";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

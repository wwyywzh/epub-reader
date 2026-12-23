import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import { listBooks } from "@/lib/db";
import { generateOpdsBooksFeed, generateOpdsRootFeed } from "@/lib/opds";

export const runtime = "nodejs";

function getRequestOrigin(req: NextRequest): string {
  const proto = req.headers.get("x-forwarded-proto") || "http";
  const host =
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    req.nextUrl.host;
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const denied = await requireAuth(req, { basicRealm: "InkLeaf OPDS" });
  if (denied) return denied;

  const origin = getRequestOrigin(req);
  const catalog = req.nextUrl.searchParams.get("catalog");

  if (!catalog) {
    const xml = generateOpdsRootFeed(origin);
    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type":
          "application/atom+xml; profile=opds-catalog; kind=navigation; charset=utf-8",
      },
    });
  }

  const allBooks = listBooks();
  let filtered = allBooks;
  let title = "全部书籍";
  let id = "urn:inkleaf:opds:all";
  let selfUrl = `${origin}/api/opds?catalog=all`;

  if (catalog === "recent") {
    filtered = allBooks.filter(
      (b) => (b.progress_updated_at || b.last_opened_at) != null
    );
    title = "最近阅读";
    id = "urn:inkleaf:opds:recent";
    selfUrl = `${origin}/api/opds?catalog=recent`;
  } else if (catalog === "search") {
    const q = (req.nextUrl.searchParams.get("q") || "").trim();
    const lower = q.toLowerCase();
    filtered = lower
      ? allBooks.filter(
          (b) =>
            b.title.toLowerCase().includes(lower) ||
            b.author.toLowerCase().includes(lower) ||
            b.description.toLowerCase().includes(lower)
        )
      : allBooks;
    title = q ? `搜索：${q}` : "搜索结果";
    id = `urn:inkleaf:opds:search:${encodeURIComponent(q)}`;
    selfUrl = `${origin}/api/opds?catalog=search&q=${encodeURIComponent(q)}`;
  }

  const xml = generateOpdsBooksFeed({
    origin,
    selfUrl,
    id,
    title,
    books: filtered,
  });

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type":
        "application/atom+xml; profile=opds-catalog; kind=acquisition; charset=utf-8",
    },
  });
}

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import { generateOpenSearchXml } from "@/lib/opds";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const denied = await requireAuth(req, { basicRealm: "InkLeaf OPDS" });
  if (denied) return denied;

  const proto = req.headers.get("x-forwarded-proto") || "http";
  const host =
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    req.nextUrl.host;
  const origin = `${proto}://${host}`;

  return new NextResponse(generateOpenSearchXml(origin), {
    status: 200,
    headers: {
      "Content-Type": "application/opensearchdescription+xml; charset=utf-8",
    },
  });
}

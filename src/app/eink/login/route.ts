import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  getActivePassword,
  signAuthToken,
  verifyPassword,
} from "@/lib/auth";
import { renderEinkLoginPage } from "@/lib/eink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/eink";
  const trimmed = raw.trim();
  if (trimmed.startsWith("/eink") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  return "/eink";
}

export async function GET(req: NextRequest) {
  const nextPath = sanitizeNextPath(req.nextUrl.searchParams.get("next"));
  return new NextResponse(renderEinkLoginPage(nextPath), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(req: NextRequest) {
  let password = "";
  let nextPath = "/eink";

  try {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const text = await req.text();
      const params = new URLSearchParams(text);
      password = params.get("password") ?? "";
      nextPath = sanitizeNextPath(params.get("next"));
    } else {
      const form = await req.formData();
      password = String(form.get("password") ?? "");
      nextPath = sanitizeNextPath(String(form.get("next") ?? "/eink"));
    }
  } catch {
    return new NextResponse(renderEinkLoginPage("/eink", "请求格式无效，请重试"), {
      status: 400,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  if (!verifyPassword(password)) {
    return new NextResponse(renderEinkLoginPage(nextPath, "密码错误，请重试"), {
      status: 401,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const res = NextResponse.redirect(new URL(nextPath, req.url), { status: 303 });
  const activePwd = getActivePassword();
  if (activePwd) {
    res.cookies.set(AUTH_COOKIE_NAME, signAuthToken(activePwd), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  return res;
}

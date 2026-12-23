import { NextRequest, NextResponse } from "next/server";

const EINK_UA_RE = /Kindle|Kobo|PocketBook|Tolino|NOOK|Silk\/.*Kindle|E-Ink/i;
const MODE_COOKIE = "inkleaf_mode";

function toEinkPath(pathname: string): string {
  if (pathname === "/") return "/eink";
  if (pathname.startsWith("/read/")) {
    return `/eink${pathname}`;
  }
  return "/eink";
}

export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const modeParam = searchParams.get("mode");

  // Explicit switch to full web app: remember preference in cookie
  if (modeParam === "full") {
    const cleanUrl = req.nextUrl.clone();
    cleanUrl.searchParams.delete("mode");
    const res = NextResponse.redirect(cleanUrl);
    res.cookies.set(MODE_COOKIE, "full", {
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      sameSite: "lax",
    });
    return res;
  }

  // Explicit switch to E-Ink mode
  if (modeParam === "eink") {
    const target = req.nextUrl.clone();
    target.pathname = toEinkPath(pathname);
    target.searchParams.delete("mode");
    const res = NextResponse.redirect(target);
    res.cookies.delete(MODE_COOKIE);
    return res;
  }

  // Auto-detect e-ink browser unless user opted into full mode
  const modeCookie = req.cookies.get(MODE_COOKIE)?.value;
  if (modeCookie !== "full") {
    const ua = req.headers.get("user-agent") || "";
    if (EINK_UA_RE.test(ua)) {
      const target = req.nextUrl.clone();
      target.pathname = toEinkPath(pathname);
      return NextResponse.redirect(target);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/read/:path*"],
};

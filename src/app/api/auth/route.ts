import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  getActivePassword,
  isAuthRequired,
  isRequestAuthenticated,
  signAuthToken,
  verifyPassword,
} from "@/lib/auth";

export async function GET(req: NextRequest) {
  const authRequired = isAuthRequired();
  const authenticated = await isRequestAuthenticated(
    req.headers.get("authorization")
  );
  return NextResponse.json({ authRequired, authenticated });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const password = typeof body.password === "string" ? body.password : "";

  if (!verifyPassword(password)) {
    return NextResponse.json({ error: "密码错误" }, { status: 401 });
  }

  const active = getActivePassword();
  const res = NextResponse.json({ ok: true });
  if (active) {
    res.cookies.set(AUTH_COOKIE_NAME, signAuthToken(active), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(AUTH_COOKIE_NAME);
  return res;
}

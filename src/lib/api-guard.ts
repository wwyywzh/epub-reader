import { NextRequest, NextResponse } from "next/server";
import { isRequestAuthenticated } from "./auth";

export async function requireAuth(
  req?: NextRequest,
  options?: { basicRealm?: string }
): Promise<NextResponse | null> {
  const authHeader = req?.headers.get("authorization") ?? null;
  const ok = await isRequestAuthenticated(authHeader);
  if (!ok) {
    const headers: Record<string, string> = {};
    if (options?.basicRealm) {
      headers["WWW-Authenticate"] = `Basic realm="${options.basicRealm}"`;
    }
    return NextResponse.json(
      { error: "未授权，请先输入访问密码" },
      { status: 401, headers }
    );
  }
  return null;
}

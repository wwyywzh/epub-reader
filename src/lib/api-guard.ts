import { NextResponse } from "next/server";
import { isRequestAuthenticated } from "./auth";

export async function requireAuth(): Promise<NextResponse | null> {
  const ok = await isRequestAuthenticated();
  if (!ok) {
    return NextResponse.json({ error: "未授权，请先输入访问密码" }, { status: 401 });
  }
  return null;
}

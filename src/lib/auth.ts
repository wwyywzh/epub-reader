import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getSettingRaw } from "./db";

export const AUTH_COOKIE_NAME = "epub_reader_auth";

export function getActivePassword(): string {
  // Environment variable takes precedence; otherwise check SQLite setting
  const envPwd = process.env.ACCESS_PASSWORD?.trim();
  if (envPwd) return envPwd;
  const dbPwd = getSettingRaw("access_password")?.trim();
  return dbPwd || "";
}

export function isAuthRequired(): boolean {
  return getActivePassword().length > 0;
}

export function signAuthToken(password: string): string {
  return crypto
    .createHmac("sha256", `epub-reader-v1:${password}`)
    .update("authorized")
    .digest("hex");
}

export function verifyPassword(input: string): boolean {
  const expected = getActivePassword();
  if (!expected) return true;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function isRequestAuthenticated(
  authHeader?: string | null
): Promise<boolean> {
  const password = getActivePassword();
  if (!password) return true;

  // Support HTTP Basic Auth for external OPDS reader apps
  if (authHeader && authHeader.startsWith("Basic ")) {
    try {
      const decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString(
        "utf8"
      );
      const colonIdx = decoded.indexOf(":");
      const providedPwd = colonIdx >= 0 ? decoded.slice(colonIdx + 1) : decoded;
      if (verifyPassword(providedPwd)) return true;
    } catch {
      // fall through to cookie check
    }
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (!token) return false;
  const expected = signAuthToken(password);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

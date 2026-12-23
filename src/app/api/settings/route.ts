import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import {
  getAiSettings,
  getReaderSettings,
  saveAiSettings,
  saveReaderSettings,
  setSettingRaw,
} from "@/lib/db";
import { getActivePassword } from "@/lib/auth";
import { AiSettingsPublic } from "@/lib/types";

export const runtime = "nodejs";

function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "••••••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

function toPublicAiSettings(): AiSettingsPublic {
  const ai = getAiSettings();
  return {
    baseUrl: ai.baseUrl,
    hasApiKey: ai.apiKey.length > 0,
    apiKeyPreview: maskApiKey(ai.apiKey),
    model: ai.model,
    systemPrompt: ai.systemPrompt,
  };
}

export async function GET() {
  const denied = await requireAuth();
  if (denied) return denied;

  const envPasswordLocked = Boolean(process.env.ACCESS_PASSWORD?.trim());
  const hasPassword = getActivePassword().length > 0;

  return NextResponse.json({
    reader: getReaderSettings(),
    ai: toPublicAiSettings(),
    hasPassword,
    envPasswordLocked,
  });
}

export async function PUT(req: NextRequest) {
  const denied = await requireAuth();
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));

  if (body.reader && typeof body.reader === "object") {
    saveReaderSettings(body.reader);
  }

  if (body.ai && typeof body.ai === "object") {
    const patch: Record<string, string> = {};
    if (typeof body.ai.baseUrl === "string") patch.baseUrl = body.ai.baseUrl;
    if (typeof body.ai.model === "string") patch.model = body.ai.model;
    if (typeof body.ai.systemPrompt === "string")
      patch.systemPrompt = body.ai.systemPrompt;
    // Only update API key if explicitly provided (empty string clears if clearApiKey=true)
    if (typeof body.ai.apiKey === "string" && body.ai.apiKey.trim().length > 0) {
      patch.apiKey = body.ai.apiKey;
    } else if (body.ai.clearApiKey === true) {
      patch.apiKey = "";
    }
    saveAiSettings(patch);
  }

  if (
    typeof body.accessPassword === "string" &&
    !process.env.ACCESS_PASSWORD?.trim()
  ) {
    setSettingRaw("access_password", body.accessPassword.trim());
  }

  return NextResponse.json({
    reader: getReaderSettings(),
    ai: toPublicAiSettings(),
    hasPassword: getActivePassword().length > 0,
    envPasswordLocked: Boolean(process.env.ACCESS_PASSWORD?.trim()),
  });
}

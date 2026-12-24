import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import {
  getAiSettings,
  getReaderSettings,
  getTtsSettings,
  saveAiSettings,
  saveReaderSettings,
  saveTtsSettings,
  setSettingRaw,
} from "@/lib/db";
import {
  AUTH_COOKIE_NAME,
  getActivePassword,
  signAuthToken,
} from "@/lib/auth";
import { AiSettingsPublic, TtsProvider, TtsSettingsPublic } from "@/lib/types";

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

function toPublicTtsSettings(): TtsSettingsPublic {
  const tts = getTtsSettings();
  return {
    provider: tts.provider,
    edgeVoice: tts.edgeVoice,
    openaiBaseUrl: tts.openaiBaseUrl,
    hasOpenaiApiKey: tts.openaiApiKey.length > 0,
    openaiApiKeyPreview: maskApiKey(tts.openaiApiKey),
    openaiModel: tts.openaiModel,
    openaiVoice: tts.openaiVoice,
    deepgramBaseUrl: tts.deepgramBaseUrl,
    hasDeepgramApiKey: tts.deepgramApiKey.length > 0,
    deepgramApiKeyPreview: maskApiKey(tts.deepgramApiKey),
    deepgramVoice: tts.deepgramVoice,
    rate: tts.rate,
  };
}

const VALID_PROVIDERS = new Set<TtsProvider>([
  "edge",
  "openai",
  "deepgram",
  "browser",
]);

export async function GET(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const envPasswordLocked = Boolean(process.env.ACCESS_PASSWORD?.trim());
  const hasPassword = getActivePassword().length > 0;

  return NextResponse.json({
    reader: getReaderSettings(),
    ai: toPublicAiSettings(),
    tts: toPublicTtsSettings(),
    hasPassword,
    envPasswordLocked,
  });
}

export async function PUT(req: NextRequest) {
  const denied = await requireAuth(req);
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
    if (typeof body.ai.apiKey === "string" && body.ai.apiKey.trim().length > 0) {
      patch.apiKey = body.ai.apiKey;
    } else if (body.ai.clearApiKey === true) {
      patch.apiKey = "";
    }
    saveAiSettings(patch);
  }

  if (body.tts && typeof body.tts === "object") {
    const patch: Record<string, unknown> = {};
    if (VALID_PROVIDERS.has(body.tts.provider)) {
      patch.provider = body.tts.provider;
    }
    if (typeof body.tts.edgeVoice === "string")
      patch.edgeVoice = body.tts.edgeVoice;
    if (typeof body.tts.openaiBaseUrl === "string")
      patch.openaiBaseUrl = body.tts.openaiBaseUrl;
    if (
      typeof body.tts.openaiApiKey === "string" &&
      body.tts.openaiApiKey.trim().length > 0
    ) {
      patch.openaiApiKey = body.tts.openaiApiKey;
    } else if (body.tts.clearOpenaiApiKey === true) {
      patch.openaiApiKey = "";
    }
    if (typeof body.tts.openaiModel === "string")
      patch.openaiModel = body.tts.openaiModel;
    if (typeof body.tts.openaiVoice === "string")
      patch.openaiVoice = body.tts.openaiVoice;
    if (typeof body.tts.deepgramBaseUrl === "string")
      patch.deepgramBaseUrl = body.tts.deepgramBaseUrl;
    if (
      typeof body.tts.deepgramApiKey === "string" &&
      body.tts.deepgramApiKey.trim().length > 0
    ) {
      patch.deepgramApiKey = body.tts.deepgramApiKey;
    } else if (body.tts.clearDeepgramApiKey === true) {
      patch.deepgramApiKey = "";
    }
    if (typeof body.tts.deepgramVoice === "string")
      patch.deepgramVoice = body.tts.deepgramVoice;
    if (typeof body.tts.rate === "number") patch.rate = body.tts.rate;
    saveTtsSettings(patch);
  }

  let updatedPassword: string | null = null;
  if (
    typeof body.accessPassword === "string" &&
    !process.env.ACCESS_PASSWORD?.trim()
  ) {
    const trimmed = body.accessPassword.trim();
    updatedPassword = trimmed;
    setSettingRaw("access_password", trimmed);
  }

  const res = NextResponse.json({
    reader: getReaderSettings(),
    ai: toPublicAiSettings(),
    tts: toPublicTtsSettings(),
    hasPassword: getActivePassword().length > 0,
    envPasswordLocked: Boolean(process.env.ACCESS_PASSWORD?.trim()),
  });

  if (updatedPassword !== null) {
    if (updatedPassword.length > 0) {
      res.cookies.set(AUTH_COOKIE_NAME, signAuthToken(updatedPassword), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
    } else {
      res.cookies.delete(AUTH_COOKIE_NAME);
    }
  }

  return res;
}

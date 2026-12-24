import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { requireAuth } from "@/lib/api-guard";
import { getAiSettings, getTtsSettings } from "@/lib/db";
import {
  SynthesizedAudio,
  synthesizeDeepgramTts,
} from "@/lib/deepgram-tts";

export const runtime = "nodejs";

// Lightweight in-memory LRU cache for recent audio segments (max 80 chunks)
const MAX_CACHE_ENTRIES = 80;
declare global {
  // eslint-disable-next-line no-var
  var __ttsAudioCache: Map<string, SynthesizedAudio | Buffer> | undefined;
}

function getAudioCache(): Map<string, SynthesizedAudio | Buffer> {
  if (!global.__ttsAudioCache) {
    global.__ttsAudioCache = new Map();
  }
  return global.__ttsAudioCache;
}

function cacheGet(key: string): SynthesizedAudio | undefined {
  const cache = getAudioCache();
  const val = cache.get(key);
  if (!val) return undefined;
  if (Buffer.isBuffer(val)) {
    cache.delete(key);
    return undefined;
  }
  // Refresh LRU order
  cache.delete(key);
  cache.set(key, val);
  return val;
}

function cacheSet(key: string, entry: SynthesizedAudio) {
  const cache = getAudioCache();
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, entry);
}

function formatEdgeRate(rate: number): string {
  const pct = Math.round((rate - 1) * 100);
  if (pct >= 0) return `+${pct}%`;
  return `${pct}%`;
}

async function synthesizeEdgeTts(
  text: string,
  voice: string,
  rate: number
): Promise<Buffer> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 12000,
    synthesisTimeoutMs: 25000,
  });
  try {
    await tts.setMetadata(
      voice || "zh-CN-XiaoxiaoNeural",
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
    );
    const { audioStream } = tts.toStream(text, {
      rate: formatEdgeRate(rate),
    });

    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on("data", (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on("end", () => resolve());
      audioStream.on("error", (err: Error) => reject(err));
    });

    return Buffer.concat(chunks);
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
}

async function synthesizeOpenAiTts(params: {
  text: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  voice: string;
  rate: number;
}): Promise<Buffer> {
  const url = `${params.baseUrl.replace(/\/+$/, "")}/audio/speech`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: params.model || "tts-1",
      input: params.text,
      voice: params.voice || "alloy",
      speed: Math.max(0.25, Math.min(4.0, params.rate)),
      response_format: "mp3",
    }),
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI TTS 接口返回 ${res.status}: ${errText.slice(0, 200)}`);
  }

  return Buffer.from(await res.arrayBuffer());
}

export async function POST(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json({ error: "缺少朗读文本" }, { status: 400 });
  }
  if (text.length > 2000) {
    return NextResponse.json({ error: "单次朗读文本过长" }, { status: 400 });
  }

  const savedTts = getTtsSettings();
  const savedAi = getAiSettings();

  const provider =
    body.provider === "edge" ||
    body.provider === "openai" ||
    body.provider === "deepgram"
      ? body.provider
      : savedTts.provider === "openai" || savedTts.provider === "deepgram"
      ? savedTts.provider
      : "edge";

  const rate =
    typeof body.rate === "number" && Number.isFinite(body.rate)
      ? Math.max(0.5, Math.min(2.5, body.rate))
      : savedTts.rate;

  const voice =
    typeof body.voice === "string" && body.voice.trim()
      ? body.voice.trim()
      : provider === "edge"
      ? savedTts.edgeVoice
      : provider === "deepgram"
      ? savedTts.deepgramVoice
      : savedTts.openaiVoice;

  const openaiBaseUrl = (savedTts.openaiBaseUrl || savedAi.baseUrl || "").trim();
  const openaiApiKey = (savedTts.openaiApiKey || savedAi.apiKey || "").trim();
  const openaiModel = savedTts.openaiModel || "tts-1";
  const deepgramBaseUrl = (
    savedTts.deepgramBaseUrl || "https://api.deepgram.com"
  ).trim();
  const deepgramApiKey = (savedTts.deepgramApiKey || "").trim();

  const providerScope =
    provider === "openai"
      ? `${openaiBaseUrl}|${openaiModel}`
      : provider === "deepgram"
      ? deepgramBaseUrl
      : "";

  const cacheKey = crypto
    .createHash("sha256")
    .update(`${provider}|${voice}|${rate.toFixed(2)}|${providerScope}|${text}`)
    .digest("hex");

  const cached = cacheGet(cacheKey);
  if (cached) {
    return new NextResponse(new Uint8Array(cached.buffer), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(cached.buffer.length),
        "X-TTS-Cache": "HIT",
        "X-TTS-Audio-Rate": String(cached.appliedRate),
      },
    });
  }

  try {
    let audioBuffer: Buffer;
    let appliedRate = rate;

    if (provider === "openai") {
      if (!openaiBaseUrl) {
        return NextResponse.json(
          { error: "请先在设置中配置 OpenAI 兼容接口地址" },
          { status: 400 }
        );
      }
      audioBuffer = await synthesizeOpenAiTts({
        text,
        baseUrl: openaiBaseUrl,
        apiKey: openaiApiKey,
        model: openaiModel,
        voice,
        rate,
      });
    } else if (provider === "deepgram") {
      if (!deepgramApiKey) {
        return NextResponse.json(
          { error: "请先在设置中配置 Deepgram API Key" },
          { status: 400 }
        );
      }
      const result = await synthesizeDeepgramTts({
        text,
        baseUrl: deepgramBaseUrl,
        apiKey: deepgramApiKey,
        voice,
        rate,
      });
      audioBuffer = result.buffer;
      appliedRate = result.appliedRate;
    } else {
      audioBuffer = await synthesizeEdgeTts(text, voice, rate);
    }

    if (audioBuffer.length === 0) {
      return NextResponse.json({ error: "语音合成返回空音频" }, { status: 502 });
    }

    cacheSet(cacheKey, { buffer: audioBuffer, appliedRate });
    return new NextResponse(new Uint8Array(audioBuffer), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(audioBuffer.length),
        "X-TTS-Cache": "MISS",
        "X-TTS-Audio-Rate": String(appliedRate),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "TTS 语音合成失败";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

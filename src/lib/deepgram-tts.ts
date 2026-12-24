export interface SynthesizedAudio {
  buffer: Buffer;
  appliedRate: number;
}

const MAX_NO_SPEED_MODELS = 200;

declare global {
  // eslint-disable-next-line no-var
  var __ttsDeepgramNoSpeedModels: Set<string> | undefined;
}

function getNoSpeedModels(): Set<string> {
  if (!global.__ttsDeepgramNoSpeedModels) {
    global.__ttsDeepgramNoSpeedModels = new Set();
  }
  return global.__ttsDeepgramNoSpeedModels;
}

function rememberNoSpeedModel(key: string) {
  const set = getNoSpeedModels();
  if (set.size >= MAX_NO_SPEED_MODELS) {
    const oldest = set.values().next().value;
    if (oldest) set.delete(oldest);
  }
  set.add(key);
}

export function clearDeepgramNoSpeedCache() {
  getNoSpeedModels().clear();
}

export function resolveDeepgramSpeakUrl(baseUrl: string, model: string): string {
  const trimmed = (baseUrl || "https://api.deepgram.com")
    .trim()
    .replace(/\/+$/, "");
  const isFlux = model.toLowerCase().startsWith("flux-");
  const speakPath = isFlux ? "/v2/speak" : "/v1/speak";

  if (/\/v[12]\/speak$/i.test(trimmed)) {
    return `${trimmed.replace(/\/v[12]\/speak$/i, "")}${speakPath}`;
  }
  if (/\/speak$/i.test(trimmed)) {
    return trimmed;
  }
  if (/\/v[12]$/i.test(trimmed)) {
    return `${trimmed.replace(/\/v[12]$/i, "")}${speakPath}`;
  }
  return `${trimmed}${speakPath}`;
}

export function resolveDeepgramSpeed(
  model: string,
  rate: number
): number | null {
  if (Math.abs(rate - 1.0) < 0.01) return null;
  const m = model.toLowerCase();

  if (m.startsWith("flux-")) {
    const min = m.endsWith("-en") ? 0.5 : 0.85;
    const max = m.endsWith("-en") ? 1.5 : 1.15;
    const clamped = Math.max(min, Math.min(max, rate));
    const stepped = Number((Math.round(clamped * 20) / 20).toFixed(2));
    return Math.abs(stepped - 1.0) < 0.01 ? null : stepped;
  }

  if (m.startsWith("aura-2-")) {
    if (m.endsWith("-en")) {
      const clamped = Number(Math.max(0.7, Math.min(1.5, rate)).toFixed(2));
      return Math.abs(clamped - 1.0) < 0.01 ? null : clamped;
    }
    if (m.endsWith("-es")) {
      const clamped = Number(Math.max(0.9, Math.min(1.5, rate)).toFixed(2));
      return Math.abs(clamped - 1.0) < 0.01 ? null : clamped;
    }
    return null;
  }

  return null;
}

export function extractDeepgramErrorMessage(errText: string): string {
  try {
    const parsed = JSON.parse(errText) as {
      err_msg?: unknown;
      message?: unknown;
      error?: unknown;
      description?: unknown;
    };
    const msg =
      parsed.err_msg ?? parsed.message ?? parsed.error ?? parsed.description;
    if (typeof msg === "string" && msg.trim()) {
      return msg.trim().slice(0, 200);
    }
  } catch {
    // non-JSON response
  }
  return errText.slice(0, 200);
}

export async function synthesizeDeepgramTts(params: {
  text: string;
  baseUrl: string;
  apiKey: string;
  voice: string;
  rate: number;
}): Promise<SynthesizedAudio> {
  const model = (params.voice || "aura-2-thalia-en").trim();
  const endpoint = resolveDeepgramSpeakUrl(params.baseUrl, model);
  let baseEndpointUrl: URL;
  try {
    baseEndpointUrl = new URL(endpoint);
  } catch {
    throw new Error("Deepgram Base URL 格式无效，请检查设置");
  }

  const authHeader = /^(token|bearer)\s+/i.test(params.apiKey)
    ? params.apiKey
    : `Token ${params.apiKey}`;

  const requestAudio = async (speed: number | null) => {
    const url = new URL(baseEndpointUrl.toString());
    url.searchParams.set("model", model);
    url.searchParams.set("encoding", "mp3");
    if (speed !== null) {
      url.searchParams.set("speed", String(speed));
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    headers["Authorization"] = authHeader;

    return fetch(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({ text: params.text }),
      signal: AbortSignal.timeout(30000),
    });
  };

  const noSpeedKey = `${baseEndpointUrl.origin}|${model.toLowerCase()}`;
  const candidateSpeed = resolveDeepgramSpeed(model, params.rate);
  const speedParam =
    candidateSpeed !== null && !getNoSpeedModels().has(noSpeedKey)
      ? candidateSpeed
      : null;

  let appliedRate = speedParam ?? 1.0;
  let res = await requestAudio(speedParam);

  // If the selected voice/language rejects speed, retry gracefully at nominal speed
  // and let the client adjust playbackRate.
  if (!res.ok && speedParam !== null && res.status === 400) {
    const errText = await res.text().catch(() => "");
    if (/speed/i.test(errText)) {
      if (/speed_not_supported|not[\s_-]*supported/i.test(errText)) {
        rememberNoSpeedModel(noSpeedKey);
      }
      appliedRate = 1.0;
      res = await requestAudio(null);
    } else {
      throw new Error(
        `Deepgram TTS 接口返回 ${res.status}: ${extractDeepgramErrorMessage(errText)}`
      );
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Deepgram TTS 接口返回 ${res.status}: ${extractDeepgramErrorMessage(errText)}`
    );
  }

  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    appliedRate,
  };
}

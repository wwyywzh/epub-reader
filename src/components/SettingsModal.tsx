"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Headphones,
  KeyRound,
  Loader2,
  Sparkles,
  X,
  AlertCircle,
} from "lucide-react";
import {
  AiSettingsPublic,
  DEEPGRAM_TTS_VOICES,
  DEFAULT_TTS_SETTINGS,
  EDGE_TTS_VOICES,
  TtsProvider,
  TtsSettingsPublic,
} from "@/lib/types";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const PRESETS = [
  {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  {
    label: "Ollama (本地)",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:7b",
  },
  {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
  },
];

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  // AI settings
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiKeyPreview, setApiKeyPreview] = useState("");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [clearApiKey, setClearApiKey] = useState(false);
  const [model, setModel] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");

  // TTS settings
  const [ttsProvider, setTtsProvider] = useState<TtsProvider>(
    DEFAULT_TTS_SETTINGS.provider
  );
  const [edgeVoice, setEdgeVoice] = useState(DEFAULT_TTS_SETTINGS.edgeVoice);
  const [ttsOpenaiBaseUrl, setTtsOpenaiBaseUrl] = useState("");
  const [ttsOpenaiApiKey, setTtsOpenaiApiKey] = useState("");
  const [hasTtsApiKey, setHasTtsApiKey] = useState(false);
  const [clearTtsApiKey, setClearTtsApiKey] = useState(false);
  const [ttsApiKeyPreview, setTtsApiKeyPreview] = useState("");
  const [ttsOpenaiModel, setTtsOpenaiModel] = useState(
    DEFAULT_TTS_SETTINGS.openaiModel
  );
  const [ttsOpenaiVoice, setTtsOpenaiVoice] = useState(
    DEFAULT_TTS_SETTINGS.openaiVoice
  );
  const [deepgramBaseUrl, setDeepgramBaseUrl] = useState(
    DEFAULT_TTS_SETTINGS.deepgramBaseUrl
  );
  const [deepgramApiKey, setDeepgramApiKey] = useState("");
  const [hasDeepgramApiKey, setHasDeepgramApiKey] = useState(false);
  const [clearDeepgramApiKey, setClearDeepgramApiKey] = useState(false);
  const [deepgramApiKeyPreview, setDeepgramApiKeyPreview] = useState("");
  const [deepgramVoice, setDeepgramVoice] = useState(
    DEFAULT_TTS_SETTINGS.deepgramVoice
  );
  const [ttsRate, setTtsRate] = useState(DEFAULT_TTS_SETTINGS.rate);

  // Password settings
  const [hasPassword, setHasPassword] = useState(false);
  const [envPasswordLocked, setEnvPasswordLocked] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);

  const [statusMsg, setStatusMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setStatusMsg(null);
    setApiKey("");
    setClearApiKey(false);
    setTtsOpenaiApiKey("");
    setClearTtsApiKey(false);
    setDeepgramApiKey("");
    setClearDeepgramApiKey(false);
    setNewPassword("");
    setClearPassword(false);

    fetch("/api/settings")
      .then((r) => r.json())
      .then(
        (data: {
          ai?: AiSettingsPublic;
          tts?: TtsSettingsPublic;
          hasPassword?: boolean;
          envPasswordLocked?: boolean;
        }) => {
          if (data.ai) {
            setBaseUrl(data.ai.baseUrl);
            setHasApiKey(data.ai.hasApiKey);
            setApiKeyPreview(data.ai.apiKeyPreview);
            setModel(data.ai.model);
            setSystemPrompt(data.ai.systemPrompt);
          }
          if (data.tts) {
            setTtsProvider(data.tts.provider);
            setEdgeVoice(data.tts.edgeVoice);
            setTtsOpenaiBaseUrl(data.tts.openaiBaseUrl);
            setHasTtsApiKey(data.tts.hasOpenaiApiKey);
            setTtsApiKeyPreview(data.tts.openaiApiKeyPreview);
            setTtsOpenaiModel(data.tts.openaiModel);
            setTtsOpenaiVoice(data.tts.openaiVoice);
            setDeepgramBaseUrl(data.tts.deepgramBaseUrl);
            setHasDeepgramApiKey(data.tts.hasDeepgramApiKey);
            setDeepgramApiKeyPreview(data.tts.deepgramApiKeyPreview);
            setDeepgramVoice(data.tts.deepgramVoice);
            setTtsRate(data.tts.rate);
          }
          setHasPassword(Boolean(data.hasPassword));
          setEnvPasswordLocked(Boolean(data.envPasswordLocked));
        }
      )
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const payload: Record<string, unknown> = {
        ai: {
          baseUrl,
          model,
          systemPrompt,
          ...(clearApiKey
            ? { clearApiKey: true }
            : apiKey.trim()
            ? { apiKey: apiKey.trim() }
            : {}),
        },
        tts: {
          provider: ttsProvider,
          edgeVoice,
          openaiBaseUrl: ttsOpenaiBaseUrl,
          openaiModel: ttsOpenaiModel,
          openaiVoice: ttsOpenaiVoice,
          deepgramBaseUrl,
          deepgramVoice,
          rate: ttsRate,
          ...(clearTtsApiKey
            ? { clearOpenaiApiKey: true }
            : ttsOpenaiApiKey.trim()
            ? { openaiApiKey: ttsOpenaiApiKey.trim() }
            : {}),
          ...(clearDeepgramApiKey
            ? { clearDeepgramApiKey: true }
            : deepgramApiKey.trim()
            ? { deepgramApiKey: deepgramApiKey.trim() }
            : {}),
        },
      };
      if (!envPasswordLocked) {
        if (clearPassword) {
          payload.accessPassword = "";
        } else if (newPassword.trim()) {
          payload.accessPassword = newPassword.trim();
        }
      }

      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: "err", text: data.error || "保存失败" });
        return;
      }
      if (data.ai) {
        setHasApiKey(data.ai.hasApiKey);
        setApiKeyPreview(data.ai.apiKeyPreview);
      }
      if (data.tts) {
        setHasTtsApiKey(data.tts.hasOpenaiApiKey);
        setTtsApiKeyPreview(data.tts.openaiApiKeyPreview);
        setHasDeepgramApiKey(data.tts.hasDeepgramApiKey);
        setDeepgramApiKeyPreview(data.tts.deepgramApiKeyPreview);
      }
      setHasPassword(Boolean(data.hasPassword));
      setApiKey("");
      setClearApiKey(false);
      setTtsOpenaiApiKey("");
      setClearTtsApiKey(false);
      setDeepgramApiKey("");
      setClearDeepgramApiKey(false);
      setNewPassword("");
      setClearPassword(false);
      setStatusMsg({ type: "ok", text: "设置已保存到本地 SQLite" });
    } catch {
      setStatusMsg({ type: "err", text: "网络请求失败" });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestAi() {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/ai/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          model,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setStatusMsg({
          type: "ok",
          text: `AI 接口连接成功（回复：${String(data.reply).slice(0, 40)}）`,
        });
      } else {
        setStatusMsg({ type: "err", text: data.error || "连接测试失败" });
      }
    } catch {
      setStatusMsg({ type: "err", text: "测试请求失败" });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-card)]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-600" />
            <h2 className="text-base font-semibold">系统、AI 与听书设置</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="关闭设置"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="p-12 flex items-center justify-center text-[var(--text-muted)]">
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
            加载设置中…
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-6 space-y-6">
            {/* AI Provider Section */}
            <section className="space-y-4">
              <h3 className="text-sm font-semibold">
                AI 伴读接口（OpenAI 兼容协议）
              </h3>

              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setBaseUrl(p.baseUrl);
                      setModel(p.model);
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] hover:border-amber-600/60 hover:text-amber-700 dark:hover:text-amber-400 transition-colors cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                  Base URL
                </label>
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                    API Key {hasApiKey && `（已保存: ${apiKeyPreview}）`}
                  </label>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      setClearApiKey(false);
                    }}
                    placeholder={
                      hasApiKey
                        ? "留空保持原 Key 不变"
                        : "本地 Ollama 可留空"
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                  />
                  {hasApiKey && (
                    <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearApiKey}
                        onChange={(e) => setClearApiKey(e.target.checked)}
                        className="rounded"
                      />
                      清除已保存的 API Key
                    </label>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                    模型名称 (Model)
                  </label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="gpt-4o-mini / deepseek-chat"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                  伴读人设提示词 (System Prompt)
                </label>
                <textarea
                  rows={2}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40 resize-none"
                />
              </div>

              <button
                type="button"
                onClick={handleTestAi}
                disabled={testing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                测试 AI 连接
              </button>
            </section>

            {/* TTS Audiobook Section */}
            <section className="pt-4 border-t border-[var(--border-subtle)] space-y-3.5">
              <div className="flex items-center gap-1.5">
                <Headphones className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-semibold">听书语音引擎（TTS）</h3>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: "edge", label: "Edge 免费神经" },
                    { id: "openai", label: "OpenAI 兼容" },
                    { id: "deepgram", label: "Deepgram" },
                    { id: "browser", label: "浏览器原生" },
                  ] as Array<{ id: TtsProvider; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTtsProvider(item.id)}
                    className={`py-2 px-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                      ttsProvider === item.id
                        ? "bg-amber-600/15 border-amber-600 text-amber-700 dark:text-amber-400"
                        : "border-[var(--border-subtle)]"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {ttsProvider === "edge" && (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                    Edge 神经音色
                  </label>
                  <select
                    value={edgeVoice}
                    onChange={(e) => setEdgeVoice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                  >
                    {EDGE_TTS_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {ttsProvider === "openai" && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                      TTS Base URL（留空则复用上方 AI Base URL）
                    </label>
                    <input
                      type="url"
                      value={ttsOpenaiBaseUrl}
                      onChange={(e) => setTtsOpenaiBaseUrl(e.target.value)}
                      placeholder="例如 http://127.0.0.1:8880/v1（Kokoro-FastAPI）"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                        TTS API Key {hasTtsApiKey && `(${ttsApiKeyPreview})`}
                      </label>
                      <input
                        type="password"
                        value={ttsOpenaiApiKey}
                        onChange={(e) => {
                          setTtsOpenaiApiKey(e.target.value);
                          setClearTtsApiKey(false);
                        }}
                        placeholder="留空复用 AI Key"
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                      />
                      {hasTtsApiKey && (
                        <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearTtsApiKey}
                            onChange={(e) => setClearTtsApiKey(e.target.checked)}
                            className="rounded"
                          />
                          清除 TTS Key
                        </label>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                        TTS 模型
                      </label>
                      <input
                        type="text"
                        value={ttsOpenaiModel}
                        onChange={(e) => setTtsOpenaiModel(e.target.value)}
                        placeholder="tts-1 / kokoro"
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                        音色 (Voice)
                      </label>
                      <input
                        type="text"
                        value={ttsOpenaiVoice}
                        onChange={(e) => setTtsOpenaiVoice(e.target.value)}
                        placeholder="alloy / zf_xiaoxiao"
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                      />
                    </div>
                  </div>
                </div>
              )}

              {ttsProvider === "deepgram" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                        Deepgram API Key{" "}
                        {hasDeepgramApiKey && `（已保存: ${deepgramApiKeyPreview}）`}
                      </label>
                      <input
                        type="password"
                        value={deepgramApiKey}
                        onChange={(e) => {
                          setDeepgramApiKey(e.target.value);
                          setClearDeepgramApiKey(false);
                        }}
                        placeholder={
                          hasDeepgramApiKey
                            ? "留空保持原 Key 不变"
                            : "输入 Deepgram API Key"
                        }
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                      />
                      {hasDeepgramApiKey && (
                        <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearDeepgramApiKey}
                            onChange={(e) =>
                              setClearDeepgramApiKey(e.target.checked)
                            }
                            className="rounded"
                          />
                          清除 Deepgram Key
                        </label>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                        Base URL（可选，支持 EU 或反代）
                      </label>
                      <input
                        type="url"
                        value={deepgramBaseUrl}
                        onChange={(e) => setDeepgramBaseUrl(e.target.value)}
                        placeholder="https://api.deepgram.com"
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                        预设音色
                      </label>
                      <select
                        value={
                          DEEPGRAM_TTS_VOICES.some((v) => v.id === deepgramVoice)
                            ? deepgramVoice
                            : "__custom__"
                        }
                        onChange={(e) => {
                          if (e.target.value !== "__custom__") {
                            setDeepgramVoice(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                      >
                        <optgroup label="Aura-2（/v1/speak · 稳定低延迟）">
                          {DEEPGRAM_TTS_VOICES.filter(
                            (v) => v.group === "Aura-2"
                          ).map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Flux TTS（/v2/speak · 中英文多语种）">
                          {DEEPGRAM_TTS_VOICES.filter(
                            (v) => v.group === "Flux"
                          ).map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </optgroup>
                        {!DEEPGRAM_TTS_VOICES.some(
                          (v) => v.id === deepgramVoice
                        ) && (
                          <option value="__custom__">
                            自定义：{deepgramVoice || "未填写"}
                          </option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                        音色模型 ID (Model)
                      </label>
                      <input
                        type="text"
                        value={deepgramVoice}
                        onChange={(e) => setDeepgramVoice(e.target.value)}
                        placeholder="aura-2-thalia-en / flux-lijuan-zh"
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    支持 Deepgram Aura（<code>aura-*</code> 自动走{" "}
                    <code>/v1/speak</code>）与 Flux TTS（<code>flux-*</code>{" "}
                    自动走 <code>/v2/speak</code>，中文朗读推荐{" "}
                    <code>flux-*-zh</code>）。
                  </p>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-[var(--text-muted)]">默认朗读语速</span>
                  <span className="font-medium tabular-nums">
                    {ttsRate.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={2.0}
                  step={0.05}
                  value={ttsRate}
                  onChange={(e) => setTtsRate(Number(e.target.value))}
                  className="w-full accent-amber-600"
                />
              </div>
            </section>

            {/* Optional Local Password */}
            <section className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
              <div className="flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)]" />
                <h3 className="text-sm font-semibold">访问密码保护（可选）</h3>
              </div>

              {envPasswordLocked ? (
                <p className="text-xs text-[var(--text-muted)]">
                  当前访问密码由环境变量 <code>ACCESS_PASSWORD</code>{" "}
                  控制，如需修改请更改环境变量。
                </p>
              ) : (
                <div className="space-y-2">
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setClearPassword(false);
                    }}
                    placeholder={
                      hasPassword
                        ? "输入新密码以修改（留空不变）"
                        : "未开启密码保护，可在此设置密码"
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                  />
                  {hasPassword && (
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--text-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearPassword}
                        onChange={(e) => setClearPassword(e.target.checked)}
                        className="rounded"
                      />
                      关闭访问密码保护
                    </label>
                  )}
                </div>
              )}
            </section>

            {statusMsg && (
              <div
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs ${
                  statusMsg.type === "ok"
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : "bg-red-500/10 text-red-600 dark:text-red-400"
                }`}
              >
                {statusMsg.type === "ok" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{statusMsg.text}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-sm text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                关闭
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                保存设置
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

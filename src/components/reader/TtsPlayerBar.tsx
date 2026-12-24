"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Headphones,
  Loader2,
  Pause,
  Play,
  Settings,
  SkipBack,
  SkipForward,
  Timer,
  Volume2,
  X,
} from "lucide-react";
import {
  DEEPGRAM_TTS_VOICES,
  DEFAULT_TTS_SETTINGS,
  EDGE_TTS_VOICES,
  TtsProvider,
  TtsSettingsPublic,
} from "@/lib/types";

interface ChapterData {
  spineIndex: number;
  totalChapters: number;
  title: string;
  href: string;
  prevHref: string | null;
  prevSpineIndex: number | null;
  nextHref: string | null;
  nextSpineIndex: number | null;
  chunks: string[];
}

interface TtsPlayerBarProps {
  open: boolean;
  onClose: () => void;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  hasCover: boolean;
  spineIndex: number;
  settingsVersion?: number;
  pageSyncVersion?: number;
  getVisiblePageAnchor?: () => { visibleText: string; pageRatio: number };
  onSentenceChange?: (
    sentence: string,
    chunkIndex: number,
    totalChunks: number
  ) => void;
  onAdvanceChapter: (href: string, nextSpineIndex: number) => void;
  onOpenSettings: () => void;
}

function findBestChunkIndex(
  chunks: string[],
  visibleText: string,
  pageRatio: number
): number {
  if (chunks.length <= 1) return 0;

  const fallbackIdx = Math.max(
    0,
    Math.min(chunks.length - 1, Math.floor(pageRatio * chunks.length))
  );

  const normVis = visibleText.replace(/\s+/g, "");
  if (normVis.length < 6) return fallbackIdx;

  // Build probe prefixes from the start of the visible screen text
  const probes = [
    normVis.slice(0, Math.min(20, normVis.length)),
    normVis.slice(4, Math.min(24, normVis.length)),
    normVis.slice(0, Math.min(10, normVis.length)),
  ].filter((p) => p.length >= 6);

  const normChunks = chunks.map((c) => c.replace(/\s+/g, ""));
  const visWindow = normVis.slice(0, 140);

  for (const probe of probes) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < normChunks.length; i++) {
      const nc = normChunks[i];
      if (!nc) continue;
      if (
        nc.includes(probe) ||
        (nc.length >= 6 && visWindow.includes(nc.slice(0, Math.min(18, nc.length))))
      ) {
        const dist = Math.abs(i - fallbackIdx);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
    }
    if (bestIdx !== -1) return bestIdx;
  }

  return fallbackIdx;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
const MAX_PREFETCH_ENTRIES = 24;

type SleepMode = "off" | "15" | "30" | "60" | "chapter";

export function TtsPlayerBar({
  open,
  onClose,
  bookId,
  bookTitle,
  bookAuthor,
  hasCover,
  spineIndex,
  settingsVersion = 0,
  pageSyncVersion = 0,
  getVisiblePageAnchor,
  onSentenceChange,
  onAdvanceChapter,
  onOpenSettings,
}: TtsPlayerBarProps) {
  const [provider, setProvider] = useState<TtsProvider>(
    DEFAULT_TTS_SETTINGS.provider
  );
  const [edgeVoice, setEdgeVoice] = useState(DEFAULT_TTS_SETTINGS.edgeVoice);
  const [openaiVoice, setOpenaiVoice] = useState(
    DEFAULT_TTS_SETTINGS.openaiVoice
  );
  const [deepgramVoice, setDeepgramVoice] = useState(
    DEFAULT_TTS_SETTINGS.deepgramVoice
  );
  const [rate, setRate] = useState(DEFAULT_TTS_SETTINGS.rate);

  const [chapter, setChapter] = useState<ChapterData | null>(null);
  const [chunkIndex, setChunkIndex] = useState(0);
  const [loadingChapter, setLoadingChapter] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");

  const [sleepMode, setSleepMode] = useState<SleepMode>("off");
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);
  const [showControlsPopover, setShowControlsPopover] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const prefetchCacheRef = useRef<
    Map<string, Promise<{ url: string; appliedRate: number }>>
  >(new Map());
  const objectUrlByKeyRef = useRef<Map<string, string>>(new Map());
  const playSessionRef = useRef(0);
  const loadedSpineRef = useRef<number | null>(null);
  const shouldAutoPlayOnChapterLoadRef = useRef(false);
  const shouldStartFromBeginningRef = useRef(false);
  const emptySkipCountRef = useRef(0);
  const sleepDeadlineRef = useRef<number | null>(null);
  const lastSyncedPageVersionRef = useRef(pageSyncVersion);

  // Load saved TTS settings when opened or after SettingsModal closes
  useEffect(() => {
    if (!open) return;
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { tts?: TtsSettingsPublic }) => {
        if (data.tts) {
          setProvider(data.tts.provider);
          setEdgeVoice(data.tts.edgeVoice);
          setOpenaiVoice(data.tts.openaiVoice);
          setDeepgramVoice(data.tts.deepgramVoice);
          setRate(data.tts.rate);
        }
      })
      .catch(() => {});
  }, [open, settingsVersion]);

  const clearAudioCache = useCallback(() => {
    prefetchCacheRef.current.clear();
    for (const url of objectUrlByKeyRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    objectUrlByKeyRef.current.clear();
  }, []);

  const resetMediaSession = useCallback(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    try {
      navigator.mediaSession.playbackState = "none";
      navigator.mediaSession.setActionHandler("play", null);
      navigator.mediaSession.setActionHandler("pause", null);
      navigator.mediaSession.setActionHandler("previoustrack", null);
      navigator.mediaSession.setActionHandler("nexttrack", null);
    } catch {
      // ignore unsupported MediaSession handlers
    }
  }, []);

  const stopPlayback = useCallback(() => {
    playSessionRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute("src");
      audioRef.current.load();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setPlaying(false);
    setLoadingAudio(false);
  }, []);

  // Cleanup when closed or unmounted
  useEffect(() => {
    if (!open) {
      stopPlayback();
      clearAudioCache();
      resetMediaSession();
      loadedSpineRef.current = null;
      shouldStartFromBeginningRef.current = false;
      emptySkipCountRef.current = 0;
      setSleepMode("off");
      setSleepMinutesLeft(null);
      sleepDeadlineRef.current = null;
    }
    return () => {
      if (!open) return;
      stopPlayback();
      clearAudioCache();
      resetMediaSession();
    };
  }, [open, stopPlayback, clearAudioCache, resetMediaSession]);

  // Sleep timer tick
  useEffect(() => {
    if (!open || sleepMode === "off" || sleepMode === "chapter") {
      sleepDeadlineRef.current = null;
      setSleepMinutesLeft(null);
      return;
    }
    const mins = Number(sleepMode);
    sleepDeadlineRef.current = Date.now() + mins * 60_000;
    setSleepMinutesLeft(mins);

    const timer = setInterval(() => {
      if (!sleepDeadlineRef.current) return;
      const remainingMs = sleepDeadlineRef.current - Date.now();
      if (remainingMs <= 0) {
        stopPlayback();
        setSleepMode("off");
        setSleepMinutesLeft(null);
        sleepDeadlineRef.current = null;
      } else {
        setSleepMinutesLeft(Math.ceil(remainingMs / 60_000));
      }
    }, 10_000);

    return () => clearInterval(timer);
  }, [open, sleepMode, stopPlayback]);

  // Fetch chapter sentences whenever spineIndex changes while player is open
  useEffect(() => {
    if (!open) return;
    if (loadedSpineRef.current === spineIndex && chapter) return;

    let cancelled = false;
    setLoadingChapter(true);
    setError("");
    stopPlayback();
    clearAudioCache();

    fetch(`/api/books/${bookId}/chapter?spineIndex=${spineIndex}`, {
      cache: "no-store",
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "无法加载章节文本");
        return data as ChapterData;
      })
      .then((data) => {
        if (cancelled) return;
        loadedSpineRef.current = spineIndex;
        setChapter(data);
        lastSyncedPageVersionRef.current = pageSyncVersion;

        const startFromZero = shouldStartFromBeginningRef.current;
        shouldStartFromBeginningRef.current = false;

        let initialIdx = 0;
        if (!startFromZero && data.chunks.length > 0 && getVisiblePageAnchor) {
          const { visibleText, pageRatio } = getVisiblePageAnchor();
          initialIdx = findBestChunkIndex(data.chunks, visibleText, pageRatio);
        }
        setChunkIndex(initialIdx);
        setLoadingChapter(false);

        if (data.chunks.length > 0) {
          emptySkipCountRef.current = 0;
          if (shouldAutoPlayOnChapterLoadRef.current) {
            shouldAutoPlayOnChapterLoadRef.current = false;
            setPlaying(true);
          }
        } else if (shouldAutoPlayOnChapterLoadRef.current) {
          if (
            data.nextHref &&
            data.nextSpineIndex !== null &&
            emptySkipCountRef.current < 10
          ) {
            emptySkipCountRef.current += 1;
            shouldStartFromBeginningRef.current = true;
            onAdvanceChapter(data.nextHref, data.nextSpineIndex);
          } else {
            shouldAutoPlayOnChapterLoadRef.current = false;
            emptySkipCountRef.current = 0;
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "加载章节文本失败");
        setLoadingChapter(false);
        shouldAutoPlayOnChapterLoadRef.current = false;
        shouldStartFromBeginningRef.current = false;
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, bookId, spineIndex]);

  // Re-align TTS chunk index when the user manually turns pages within the same chapter
  useEffect(() => {
    if (!open || !chapter || chapter.chunks.length === 0) return;
    if (loadedSpineRef.current !== spineIndex) return;
    if (lastSyncedPageVersionRef.current === pageSyncVersion) return;
    lastSyncedPageVersionRef.current = pageSyncVersion;

    if (!getVisiblePageAnchor) return;
    const { visibleText, pageRatio } = getVisiblePageAnchor();
    const matchedIdx = findBestChunkIndex(chapter.chunks, visibleText, pageRatio);
    setChunkIndex((prev) => (prev === matchedIdx ? prev : matchedIdx));
  }, [open, chapter, spineIndex, pageSyncVersion, getVisiblePageAnchor]);

  const fetchAudioUrl = useCallback(
    (
      text: string,
      p: TtsProvider,
      voice: string,
      speed: number
    ): Promise<{ url: string; appliedRate: number }> => {
      const key = `${p}|${voice}|${speed.toFixed(2)}|${text}`;
      const existing = prefetchCacheRef.current.get(key);
      if (existing) {
        // Refresh insertion order for LRU behavior
        prefetchCacheRef.current.delete(key);
        prefetchCacheRef.current.set(key, existing);
        return existing;
      }

      const evictIfNeeded = () => {
        while (prefetchCacheRef.current.size >= MAX_PREFETCH_ENTRIES) {
          const oldestKey = prefetchCacheRef.current.keys().next().value;
          if (!oldestKey) break;
          const oldUrl = objectUrlByKeyRef.current.get(oldestKey);
          if (oldUrl && audioRef.current?.src === oldUrl) {
            // Skip revoking currently playing URL; refresh it to end
            const currentPromise = prefetchCacheRef.current.get(oldestKey)!;
            prefetchCacheRef.current.delete(oldestKey);
            prefetchCacheRef.current.set(oldestKey, currentPromise);
            if (prefetchCacheRef.current.size === 1) break;
            continue;
          }
          prefetchCacheRef.current.delete(oldestKey);
          if (oldUrl) {
            URL.revokeObjectURL(oldUrl);
            objectUrlByKeyRef.current.delete(oldestKey);
          }
        }
      };

      evictIfNeeded();

      const promise = fetch("/api/tts/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          provider: p,
          voice,
          rate: speed,
        }),
      })
        .then(async (res) => {
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || `语音合成失败 (${res.status})`);
          }
          const headerRate = Number(res.headers.get("X-TTS-Audio-Rate"));
          const appliedRate =
            Number.isFinite(headerRate) && headerRate > 0 ? headerRate : speed;
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          objectUrlByKeyRef.current.set(key, url);
          return { url, appliedRate };
        })
        .catch((err) => {
          prefetchCacheRef.current.delete(key);
          const oldUrl = objectUrlByKeyRef.current.get(key);
          if (oldUrl) {
            URL.revokeObjectURL(oldUrl);
            objectUrlByKeyRef.current.delete(key);
          }
          throw err;
        });

      prefetchCacheRef.current.set(key, promise);
      return promise;
    },
    []
  );

  const handleChunkFinished = useCallback(() => {
    if (!chapter) return;
    if (chunkIndex + 1 < chapter.chunks.length) {
      setChunkIndex((idx) => idx + 1);
    } else if (sleepMode === "chapter") {
      stopPlayback();
      setSleepMode("off");
    } else if (chapter.nextHref && chapter.nextSpineIndex !== null) {
      shouldAutoPlayOnChapterLoadRef.current = true;
      shouldStartFromBeginningRef.current = true;
      onAdvanceChapter(chapter.nextHref, chapter.nextSpineIndex);
    } else {
      stopPlayback();
    }
  }, [chapter, chunkIndex, sleepMode, stopPlayback, onAdvanceChapter]);

  // Core playback effect whenever playing / chunkIndex / engine / voice / rate changes
  useEffect(() => {
    if (!open || !playing || !chapter || chapter.chunks.length === 0) return;
    const text = chapter.chunks[chunkIndex];
    if (!text) return;

    const session = ++playSessionRef.current;
    setError("");
    onSentenceChange?.(text, chunkIndex, chapter.chunks.length);

    // Browser native Web Speech API
    if (provider === "browser") {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setError("当前浏览器不支持原生 Web Speech API");
        setPlaying(false);
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = rate;
      const isChinese = /[\u4e00-\u9fa5]/.test(text);
      utterance.lang = isChinese ? "zh-CN" : "en-US";
      const voices = window.speechSynthesis.getVoices();
      const matched = voices.find((v) =>
        isChinese ? v.lang.toLowerCase().startsWith("zh") : v.lang.toLowerCase().startsWith("en")
      );
      if (matched) utterance.voice = matched;

      utterance.onend = () => {
        if (playSessionRef.current !== session) return;
        handleChunkFinished();
      };
      utterance.onerror = (e) => {
        if (playSessionRef.current !== session) return;
        if (e.error !== "interrupted" && e.error !== "canceled") {
          setError(`浏览器朗读失败: ${e.error}`);
          setPlaying(false);
        }
      };

      window.speechSynthesis.speak(utterance);
      return;
    }

    // Server-synthesized audio (Edge Neural TTS, OpenAI-compatible TTS, or Deepgram TTS)
    const activeVoice =
      provider === "edge"
        ? edgeVoice
        : provider === "deepgram"
        ? deepgramVoice
        : openaiVoice;
    setLoadingAudio(true);

    // Prefetch next 2 chunks in background for gapless playback
    for (const offset of [1, 2]) {
      const nextText = chapter.chunks[chunkIndex + offset];
      if (nextText) {
        fetchAudioUrl(nextText, provider, activeVoice, rate).catch(() => {});
      }
    }

    fetchAudioUrl(text, provider, activeVoice, rate)
      .then(({ url, appliedRate }) => {
        if (playSessionRef.current !== session) return;
        setLoadingAudio(false);
        if (!audioRef.current) {
          audioRef.current = new Audio();
        }
        const audio = audioRef.current;
        const playbackRate =
          appliedRate > 0 ? Math.max(0.5, Math.min(2.5, rate / appliedRate)) : 1;
        audio.defaultPlaybackRate = playbackRate;
        audio.src = url;
        audio.playbackRate = playbackRate;
        audio.onended = () => {
          if (playSessionRef.current !== session) return;
          handleChunkFinished();
        };
        audio.onerror = () => {
          if (playSessionRef.current !== session) return;
          setError("音频播放失败");
          setPlaying(false);
        };
        audio.play().catch((err) => {
          if (playSessionRef.current !== session) return;
          setError(
            err instanceof Error
              ? `浏览器阻止自动播放，请点击播放按钮：${err.message}`
              : "请点击播放按钮开始听书"
          );
          setPlaying(false);
        });
      })
      .catch((err) => {
        if (playSessionRef.current !== session) return;
        setLoadingAudio(false);
        setError(err instanceof Error ? err.message : "语音合成失败");
        setPlaying(false);
      });
  }, [
    open,
    playing,
    chapter,
    chunkIndex,
    provider,
    edgeVoice,
    openaiVoice,
    deepgramVoice,
    rate,
    fetchAudioUrl,
    handleChunkFinished,
    onSentenceChange,
  ]);

  // Mobile lock-screen & Bluetooth Media Session controls
  useEffect(() => {
    if (!open || typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: chapter?.title || bookTitle,
        artist: bookAuthor || "墨笺阅读",
        album: bookTitle,
        artwork: hasCover
          ? [{ src: `/api/books/${bookId}/cover`, sizes: "512x512", type: "image/jpeg" }]
          : [],
      });
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";

      navigator.mediaSession.setActionHandler("play", () => setPlaying(true));
      navigator.mediaSession.setActionHandler("pause", () => stopPlayback());
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        setChunkIndex((idx) => Math.max(0, idx - 1));
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        if (chapter && chunkIndex + 1 < chapter.chunks.length) {
          setChunkIndex((idx) => idx + 1);
        }
      });
    } catch {
      // ignore unsupported MediaSession handlers
    }
  }, [
    open,
    playing,
    bookId,
    bookTitle,
    bookAuthor,
    hasCover,
    chapter,
    chunkIndex,
    stopPlayback,
  ]);

  function persistTtsPatch(patch: Partial<TtsSettingsPublic>) {
    fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tts: patch }),
    }).catch(() => {});
  }

  function handleTogglePlay() {
    if (playing) {
      stopPlayback();
    } else if (
      chapter &&
      chapter.chunks.length === 0 &&
      chapter.nextHref &&
      chapter.nextSpineIndex !== null
    ) {
      shouldAutoPlayOnChapterLoadRef.current = true;
      shouldStartFromBeginningRef.current = true;
      emptySkipCountRef.current = 1;
      onAdvanceChapter(chapter.nextHref, chapter.nextSpineIndex);
    } else {
      setPlaying(true);
    }
  }

  function handleSkipBack() {
    if (!chapter) return;
    if (chunkIndex > 0) {
      setChunkIndex((idx) => Math.max(0, idx - 1));
    } else if (chapter.prevHref && chapter.prevSpineIndex !== null) {
      if (playing) shouldAutoPlayOnChapterLoadRef.current = true;
      shouldStartFromBeginningRef.current = true;
      onAdvanceChapter(chapter.prevHref, chapter.prevSpineIndex);
    }
  }

  function handleSkipForward() {
    if (!chapter) return;
    if (chunkIndex + 1 < chapter.chunks.length) {
      setChunkIndex((idx) => idx + 1);
    } else if (chapter.nextHref && chapter.nextSpineIndex !== null) {
      if (playing) shouldAutoPlayOnChapterLoadRef.current = true;
      shouldStartFromBeginningRef.current = true;
      onAdvanceChapter(chapter.nextHref, chapter.nextSpineIndex);
    }
  }

  function handleCycleSpeed() {
    const idx = SPEED_OPTIONS.findIndex((s) => Math.abs(s - rate) < 0.05);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setRate(next);
    persistTtsPatch({ rate: next });
  }

  function handleCycleSleep() {
    const order: SleepMode[] = ["off", "15", "30", "60", "chapter"];
    const next = order[(order.indexOf(sleepMode) + 1) % order.length];
    setSleepMode(next);
  }

  if (!open) return null;

  const currentSentence = chapter?.chunks[chunkIndex] || "";
  const totalChunks = chapter?.chunks.length || 0;
  const hasPrevChapter = Boolean(chapter?.prevHref && chapter.prevSpineIndex !== null);
  const hasNextChapter = Boolean(chapter?.nextHref && chapter.nextSpineIndex !== null);

  return (
    <div className="fixed bottom-14 left-1/2 -translate-x-1/2 z-30 w-[96vw] max-w-2xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-ink)] shadow-2xl overflow-hidden">
      {/* Quick Voice & Engine Popover */}
      {showControlsPopover && (
        <div className="p-3.5 border-b border-[var(--border-subtle)] bg-black/[0.02] dark:bg-white/[0.03] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">听书引擎与音色</span>
            <button
              onClick={() => {
                setShowControlsPopover(false);
                onOpenSettings();
              }}
              className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
            >
              <Settings className="w-3 h-3" />
              高级配置
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                { id: "edge", label: "Edge 神经语音" },
                { id: "openai", label: "OpenAI 兼容" },
                { id: "deepgram", label: "Deepgram" },
                { id: "browser", label: "浏览器原生" },
              ] as Array<{ id: TtsProvider; label: string }>
            ).map((eng) => (
              <button
                key={eng.id}
                onClick={() => {
                  setProvider(eng.id);
                  persistTtsPatch({ provider: eng.id });
                }}
                className={`py-1.5 px-2 rounded-lg text-xs border transition-colors cursor-pointer ${
                  provider === eng.id
                    ? "bg-amber-600/15 border-amber-600 text-amber-700 dark:text-amber-400 font-medium"
                    : "border-[var(--border-subtle)]"
                }`}
              >
                {eng.label}
              </button>
            ))}
          </div>

          {provider === "edge" && (
            <select
              value={edgeVoice}
              onChange={(e) => {
                setEdgeVoice(e.target.value);
                persistTtsPatch({ edgeVoice: e.target.value });
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs focus:outline-none focus:ring-1 focus:ring-amber-600"
            >
              {EDGE_TTS_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          )}

          {provider === "deepgram" && (
            <select
              value={deepgramVoice}
              onChange={(e) => {
                setDeepgramVoice(e.target.value);
                persistTtsPatch({ deepgramVoice: e.target.value });
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-xs focus:outline-none focus:ring-1 focus:ring-amber-600"
            >
              {!DEEPGRAM_TTS_VOICES.some((v) => v.id === deepgramVoice) &&
                deepgramVoice && (
                  <option value={deepgramVoice}>
                    自定义：{deepgramVoice}
                  </option>
                )}
              <optgroup label="Aura-2（/v1/speak）">
                {DEEPGRAM_TTS_VOICES.filter((v) => v.group === "Aura-2").map(
                  (v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  )
                )}
              </optgroup>
              <optgroup label="Flux TTS（/v2/speak · 支持中文）">
                {DEEPGRAM_TTS_VOICES.filter((v) => v.group === "Flux").map(
                  (v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  )
                )}
              </optgroup>
            </select>
          )}
        </div>
      )}

      {/* Teleprompter / Current Sentence Caption */}
      <div className="px-4 pt-2.5 pb-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] mb-1">
          <span className="inline-flex items-center gap-1 truncate">
            <Headphones className="w-3 h-3 text-amber-600 shrink-0" />
            <span className="truncate">{chapter?.title || "准备朗读…"}</span>
          </span>
          <span className="shrink-0 tabular-nums">
            {totalChunks > 0 ? `${chunkIndex + 1} / ${totalChunks}` : "0 / 0"}
          </span>
        </div>

        {loadingChapter ? (
          <div className="text-xs text-[var(--text-muted)] py-1 flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            正在解析本章正文…
          </div>
        ) : error ? (
          <div className="text-xs text-red-500 py-1 flex items-center justify-between gap-2">
            <span className="truncate">{error}</span>
            <button
              onClick={onOpenSettings}
              className="underline shrink-0 cursor-pointer"
            >
              检查设置
            </button>
          </div>
        ) : (
          <p className="text-xs sm:text-sm leading-relaxed line-clamp-2 min-h-[1.5rem]">
            {currentSentence ||
              (hasNextChapter
                ? "本章为封面或空白页，点击播放自动跳至下一章"
                : "本章暂无可朗读的文本内容")}
          </p>
        )}
      </div>

      {/* Controls Row */}
      <div className="px-3 py-2 border-t border-[var(--border-subtle)]/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowControlsPopover((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border border-[var(--border-subtle)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            title="切换 TTS 引擎与音色"
          >
            <Volume2 className="w-3.5 h-3.5 text-amber-600" />
            <span className="hidden sm:inline">
              {provider === "edge"
                ? "Edge"
                : provider === "openai"
                ? "OpenAI"
                : provider === "deepgram"
                ? "Deepgram"
                : "原生"}
            </span>
          </button>

          <button
            onClick={handleCycleSpeed}
            className="px-2 py-1 rounded-lg text-xs font-medium tabular-nums border border-[var(--border-subtle)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            title="切换语速"
          >
            {rate.toFixed(2).replace(/\.00$/, "")}x
          </button>

          <button
            onClick={handleCycleSleep}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border transition-colors cursor-pointer ${
              sleepMode !== "off"
                ? "border-amber-600 bg-amber-600/15 text-amber-700 dark:text-amber-400"
                : "border-[var(--border-subtle)] hover:bg-black/5 dark:hover:bg-white/10"
            }`}
            title="睡眠定时关闭"
          >
            <Timer className="w-3.5 h-3.5" />
            <span className="text-[11px]">
              {sleepMode === "off"
                ? "定时"
                : sleepMode === "chapter"
                ? "本章止"
                : `${sleepMinutesLeft ?? sleepMode}m`}
            </span>
          </button>
        </div>

        {/* Transport buttons */}
        <div className="flex items-center gap-1">
          <button
            onClick={handleSkipBack}
            disabled={chunkIndex <= 0 && !hasPrevChapter}
            className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            title={chunkIndex > 0 ? "上一句" : "上一章"}
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={handleTogglePlay}
            disabled={loadingChapter || (totalChunks === 0 && !hasNextChapter)}
            className="w-9 h-9 rounded-full bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white flex items-center justify-center shadow-xs transition-colors cursor-pointer"
            title={playing ? "暂停" : "开始听书"}
          >
            {loadingAudio ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : playing ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4 translate-x-0.5" />
            )}
          </button>

          <button
            onClick={handleSkipForward}
            disabled={!chapter || (chunkIndex >= chapter.chunks.length - 1 && !hasNextChapter)}
            className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
            title={
              chapter && chunkIndex + 1 < chapter.chunks.length
                ? "下一句"
                : "下一章"
            }
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <button
          onClick={() => {
            stopPlayback();
            onClose();
          }}
          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          title="关闭听书"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

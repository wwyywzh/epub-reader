"use client";

import { useEffect, useRef, useState } from "react";
import {
  BookMarked,
  History,
  Loader2,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { AiMessage } from "@/lib/types";

export interface PendingAiAction {
  mode: "explain" | "translate" | "simplify" | "chat";
  selectedText: string;
  ts: number;
}

interface AiDrawerProps {
  open: boolean;
  onClose: () => void;
  bookId: string;
  bookTitle: string;
  chapterTitle: string;
  spineIndex: number;
  pendingAction: PendingAiAction | null;
  onPendingActionConsumed: () => void;
  onOpenSettings: () => void;
}

export function AiDrawer({
  open,
  onClose,
  bookId,
  bookTitle,
  chapterTitle,
  spineIndex,
  pendingAction,
  onPendingActionConsumed,
  onOpenSettings,
}: AiDrawerProps) {
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [input, setInput] = useState("");
  const [quoteText, setQuoteText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setLoadingHistory(true);
    fetch(`/api/ai/messages?bookId=${encodeURIComponent(bookId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.messages)) setMessages(data.messages);
      })
      .catch(() => {})
      .finally(() => setLoadingHistory(false));
  }, [open, bookId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streaming]);

  function handleStopStream() {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }

  async function runAiRequest(params: {
    mode:
      | "chat"
      | "explain"
      | "translate"
      | "simplify"
      | "chapter_summary"
      | "recap";
    question?: string;
    selectedText?: string;
    displayLabel?: string;
  }) {
    if (streaming) return;
    setError("");
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const userBubbleText =
      params.displayLabel ||
      params.question ||
      (params.mode === "chapter_summary"
        ? `总结本章${chapterTitle ? `：${chapterTitle}` : ""}`
        : params.mode === "recap"
        ? "前情提要（防剧透）"
        : params.selectedText || "");

    const tempUserId = `u-${Date.now()}`;
    const tempBotId = `a-${Date.now() + 1}`;
    let receivedAnyDelta = false;

    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        book_id: bookId,
        role: "user",
        content: userBubbleText,
        context_text: params.selectedText || null,
        chapter_title: chapterTitle,
        created_at: Date.now(),
      },
      {
        id: tempBotId,
        book_id: bookId,
        role: "assistant",
        content: "",
        chapter_title: chapterTitle,
        created_at: Date.now(),
      },
    ]);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          bookId,
          mode: params.mode,
          question: params.question || "",
          selectedText: params.selectedText || "",
          chapterTitle,
          spineIndex,
        }),
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `请求失败 (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === "[DONE]") continue;
          try {
            const parsed = JSON.parse(payload);
            if (parsed.error) {
              setError(parsed.error);
            } else if (typeof parsed.delta === "string") {
              if (parsed.delta.length > 0) receivedAnyDelta = true;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === tempBotId
                    ? { ...m, content: m.content + parsed.delta }
                    : m
                )
              );
            }
          } catch {
            // ignore
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        if (!receivedAnyDelta) {
          setMessages((prev) =>
            prev.filter((m) => m.id !== tempBotId && m.id !== tempUserId)
          );
        }
        return;
      }
      const msg = err instanceof Error ? err.message : "AI 请求失败";
      setError(msg);
      if (!receivedAnyDelta) {
        setMessages((prev) =>
          prev.filter((m) => m.id !== tempBotId && m.id !== tempUserId)
        );
        if (params.mode === "chat") {
          setInput(params.question || "");
          if (params.selectedText) setQuoteText(params.selectedText);
        }
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setStreaming(false);
    }
  }

  // Triggered when user clicks Explain / Translate / Simplify / Ask AI from text selection
  useEffect(() => {
    if (!open || !pendingAction) return;
    const action = pendingAction;
    onPendingActionConsumed();

    if (action.mode === "chat") {
      setQuoteText(action.selectedText);
    } else {
      const labelMap = {
        explain: `解释：「${action.selectedText.slice(0, 60)}${action.selectedText.length > 60 ? "…" : ""}」`,
        translate: `翻译：「${action.selectedText.slice(0, 60)}${action.selectedText.length > 60 ? "…" : ""}」`,
        simplify: `提炼：「${action.selectedText.slice(0, 60)}${action.selectedText.length > 60 ? "…" : ""}」`,
      };
      runAiRequest({
        mode: action.mode,
        selectedText: action.selectedText,
        displayLabel: labelMap[action.mode],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingAction]);

  async function handleClearHistory() {
    if (!window.confirm("清空本书的 AI 伴读对话记录？")) return;
    await fetch(`/api/ai/messages?bookId=${encodeURIComponent(bookId)}`, {
      method: "DELETE",
    });
    setMessages([]);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = input.trim();
    if (!q || streaming) return;
    const quote = quoteText;
    setInput("");
    setQuoteText("");
    runAiRequest({
      mode: "chat",
      question: q,
      selectedText: quote,
      displayLabel: q,
    });
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <aside className="relative z-10 w-[92vw] max-w-md h-full bg-[var(--bg-card)] text-[var(--text-ink)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col safe-top safe-bottom">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
            <div className="truncate">
              <h3 className="text-sm font-semibold leading-tight">AI 伴读助手</h3>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {chapterTitle || bookTitle}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={onOpenSettings}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              title="配置 AI 模型"
            >
              <Settings className="w-4 h-4" />
            </button>
            {messages.length > 0 && (
              <button
                onClick={handleClearHistory}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                title="清空对话"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Quick Action Chips */}
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-[var(--border-subtle)]/70 overflow-x-auto">
          <button
            disabled={streaming}
            onClick={() => runAiRequest({ mode: "chapter_summary" })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--border-subtle)] hover:border-amber-600/60 hover:text-amber-700 dark:hover:text-amber-400 shrink-0 transition-colors cursor-pointer disabled:opacity-50"
          >
            <BookMarked className="w-3.5 h-3.5" />
            总结本章
          </button>
          <button
            disabled={streaming}
            onClick={() => runAiRequest({ mode: "recap" })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--border-subtle)] hover:border-amber-600/60 hover:text-amber-700 dark:hover:text-amber-400 shrink-0 transition-colors cursor-pointer disabled:opacity-50"
          >
            <History className="w-3.5 h-3.5" />
            前情提要（防剧透）
          </button>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
          {loadingHistory ? (
            <div className="py-12 flex items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
              加载对话记录…
            </div>
          ) : messages.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Sparkles className="w-7 h-7 text-amber-600/60 mx-auto" />
              <p className="text-sm font-medium">随时向 AI 提问</p>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed max-w-xs mx-auto">
                可点击上方「总结本章」或「前情提要」，或在正文中划选文字进行解释、翻译与提炼。
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "bg-amber-700 text-white rounded-br-sm"
                      : "bg-black/[0.04] dark:bg-white/[0.07] rounded-bl-sm"
                  }`}
                >
                  {msg.context_text && msg.role === "user" && (
                    <div className="text-[11px] opacity-85 border-l-2 border-white/50 pl-2 mb-1.5 line-clamp-2">
                      {msg.context_text}
                    </div>
                  )}
                  {msg.content || (
                    <span className="inline-flex items-center gap-1.5 text-xs opacity-70">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      思考中…
                    </span>
                  )}
                </div>
              </div>
            ))
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 text-xs space-y-1.5">
              <p>{error}</p>
              <button
                onClick={onOpenSettings}
                className="underline font-medium cursor-pointer"
              >
                前往配置 AI 接口
              </button>
            </div>
          )}
        </div>

        {/* Input */}
        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-[var(--border-subtle)] space-y-2"
        >
          {quoteText && (
            <div className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 text-xs">
              <span className="line-clamp-2 text-[var(--text-muted)]">
                引用：「{quoteText}」
              </span>
              <button
                type="button"
                onClick={() => setQuoteText("")}
                className="p-0.5 hover:text-red-500 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder="针对当前章节提问…"
              className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40 resize-none max-h-28"
            />
            {streaming ? (
              <button
                type="button"
                onClick={handleStopStream}
                className="p-2.5 rounded-xl bg-stone-700 hover:bg-stone-800 text-white transition-colors cursor-pointer shrink-0"
                aria-label="停止生成"
                title="停止生成"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="p-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white transition-colors cursor-pointer shrink-0"
                aria-label="发送"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
      </aside>
    </div>
  );
}

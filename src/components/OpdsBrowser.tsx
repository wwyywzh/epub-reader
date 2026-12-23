"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderOpen,
  Globe,
  Loader2,
  Plus,
  Rss,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { OpdsEntry, OpdsFeed, OpdsSourcePublic } from "@/lib/types";
import { AuthGate } from "./AuthGate";

const OPDS_PRESETS = [
  {
    name: "Standard Ebooks (免费英文经典)",
    url: "https://standardebooks.org/feeds/opds",
  },
  {
    name: "Project Gutenberg",
    url: "https://m.gutenberg.org/ebooks.opds/",
  },
];

export function OpdsBrowser() {
  const [authLocked, setAuthLocked] = useState(false);
  const [sources, setSources] = useState<OpdsSourcePublic[]>([]);
  const [loadingSources, setLoadingSources] = useState(true);

  // Add source form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newUser, setNewUser] = useState("");
  const [newPass, setNewPass] = useState("");
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState("");

  // Browsing state
  const [activeSource, setActiveSource] = useState<OpdsSourcePublic | null>(null);
  const [feed, setFeed] = useState<OpdsFeed | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [feedError, setFeedError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  // Import state: entry.id -> bookId (or "loading")
  const [importMap, setImportMap] = useState<Record<string, string>>({});
  const [importError, setImportError] = useState("");

  // Local OPDS feed URL copy
  const [localFeedUrl, setLocalFeedUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setLocalFeedUrl(`${window.location.origin}/api/opds`);
    }
  }, []);

  const fetchSources = useCallback(async () => {
    setLoadingSources(true);
    try {
      const res = await fetch("/api/opds/sources", { cache: "no-store" });
      if (res.status === 401) {
        setAuthLocked(true);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setSources(data.sources || []);
        setAuthLocked(false);
      }
    } finally {
      setLoadingSources(false);
    }
  }, []);

  useEffect(() => {
    fetchSources();
  }, [fetchSources]);

  const browseSeqRef = useRef(0);
  const feedUrlRef = useRef("");

  useEffect(() => {
    feedUrlRef.current = feed?.url || "";
  }, [feed?.url]);

  const browseFeed = useCallback(
    async (
      source: OpdsSourcePublic,
      targetUrl: string,
      opts?: { pushHistory?: boolean; searchUrl?: string; query?: string }
    ) => {
      const seq = ++browseSeqRef.current;
      const prevUrl = feedUrlRef.current;
      setLoadingFeed(true);
      setFeedError("");
      setImportError("");
      try {
        const res = await fetch("/api/opds/browse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sourceId: source.id,
            url: targetUrl,
            searchUrl: opts?.searchUrl,
            query: opts?.query,
          }),
        });
        const data = await res.json();
        if (seq !== browseSeqRef.current) return;
        if (!res.ok) {
          throw new Error(data.error || "加载 OPDS 书库失败");
        }
        if (opts?.pushHistory && prevUrl) {
          setHistory((prev) => [...prev, prevUrl]);
        }
        feedUrlRef.current = data.feed?.url || targetUrl;
        setFeed(data.feed);
      } catch (err) {
        if (seq !== browseSeqRef.current) return;
        setFeedError(err instanceof Error ? err.message : "无法访问该 OPDS 书源");
      } finally {
        if (seq === browseSeqRef.current) {
          setLoadingFeed(false);
        }
      }
    },
    []
  );

  function handleSelectSource(src: OpdsSourcePublic) {
    setActiveSource(src);
    setHistory([]);
    setSearchQuery("");
    browseFeed(src, src.url, { pushHistory: false });
  }

  async function handleAddSource(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setAdding(true);
    try {
      const res = await fetch("/api/opds/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          url: newUrl,
          username: newUser,
          password: newPass,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "添加失败");
        return;
      }
      const created: OpdsSourcePublic = data.source;
      setSources((prev) => [...prev, created]);
      setNewName("");
      setNewUrl("");
      setNewUser("");
      setNewPass("");
      setShowAddForm(false);
      handleSelectSource(created);
    } catch {
      setFormError("请求失败");
    } finally {
      setAdding(false);
    }
  }

  async function handleDeleteSource(e: React.MouseEvent, src: OpdsSourcePublic) {
    e.stopPropagation();
    if (!window.confirm(`确定删除 OPDS 书源「${src.name}」吗？`)) return;
    const res = await fetch(`/api/opds/sources?id=${encodeURIComponent(src.id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setSources((prev) => prev.filter((s) => s.id !== src.id));
      if (activeSource?.id === src.id) {
        setActiveSource(null);
        setFeed(null);
        setHistory([]);
      }
    }
  }

  function handleGoBack() {
    if (!activeSource || history.length === 0) return;
    const prevUrl = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    browseFeed(activeSource, prevUrl, { pushHistory: false });
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSource || !feed?.searchUrl || !searchQuery.trim()) return;
    browseFeed(activeSource, feed.url, {
      pushHistory: true,
      searchUrl: feed.searchUrl,
      query: searchQuery.trim(),
    });
  }

  async function handleImportEntry(entry: OpdsEntry) {
    if (!activeSource || entry.epubLinks.length === 0) return;
    const link = entry.epubLinks[0];
    setImportError("");
    setImportMap((prev) => ({ ...prev, [entry.id]: "loading" }));

    try {
      const res = await fetch("/api/opds/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId: activeSource.id,
          url: link.href,
          title: entry.title,
          author: entry.author,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "导入失败");
      }
      setImportMap((prev) => ({ ...prev, [entry.id]: data.book.id }));
    } catch (err) {
      setImportMap((prev) => {
        const next = { ...prev };
        delete next[entry.id];
        return next;
      });
      setImportError(
        `导入《${entry.title}》失败：${err instanceof Error ? err.message : "未知错误"}`
      );
    }
  }

  function handleCopyFeedUrl() {
    if (!localFeedUrl) return;
    const markCopied = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    };
    const fallbackCopy = () => {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = localFeedUrl;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.top = "-9999px";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(textarea);
        if (ok) markCopied();
      } catch {
        // ignore copy failures
      }
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(localFeedUrl).then(markCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  if (authLocked) {
    return (
      <AuthGate
        onUnlocked={() => {
          setAuthLocked(false);
          fetchSources();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-paper)] safe-top safe-bottom">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-paper)]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/"
              className="p-2 -ml-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              title="返回书架"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div className="truncate">
              <h1 className="text-base font-semibold tracking-tight flex items-center gap-1.5">
                <Rss className="w-4 h-4 text-amber-600" />
                OPDS 书库集成
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                浏览远程 OPDS 1.2 / 2.0 书源并一键导入 EPUB
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-medium transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">添加书源</span>
            <span className="sm:hidden">添加</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Local OPDS Server Feed Banner */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-amber-600" />
              本地书库 OPDS 1.2 服务地址
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              可在 KOReader、静读天下（Moon+ Reader）等客户端中填入下方地址直接订阅本地书架：
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <code className="px-3 py-1.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.06] text-xs font-mono truncate max-w-[240px] sm:max-w-xs">
              {localFeedUrl || "/api/opds"}
            </code>
            <button
              onClick={handleCopyFeedUrl}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  已复制
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  复制
                </>
              )}
            </button>
          </div>
        </div>

        {/* Add Source Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddSource}
            className="rounded-2xl border border-amber-600/40 bg-[var(--bg-card)] p-5 space-y-4 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">添加外部 OPDS 书源</h2>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-[var(--text-muted)]">公开书源预设：</span>
              {OPDS_PRESETS.map((p) => (
                <button
                  key={p.url}
                  type="button"
                  onClick={() => {
                    setNewName(p.name);
                    setNewUrl(p.url);
                  }}
                  className="px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] hover:border-amber-600/60 hover:text-amber-700 dark:hover:text-amber-400 cursor-pointer"
                >
                  {p.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">
                  书源名称
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="例如：我的 Calibre-Web"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">
                  OPDS 地址（支持 1.2 Atom XML / 2.0 JSON）
                </label>
                <input
                  type="url"
                  required
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="http://192.168.1.10:8083/opds"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">
                  用户名（可选，Basic Auth）
                </label>
                <input
                  type="text"
                  value={newUser}
                  onChange={(e) => setNewUser(e.target.value)}
                  placeholder="公开书源留空"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">
                  密码（可选，安全保存在本地 SQLite）
                </label>
                <input
                  type="password"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  placeholder="公开书源留空"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                />
              </div>
            </div>

            {formError && <p className="text-xs text-red-500">{formError}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 rounded-xl text-sm text-[var(--text-muted)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={adding}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
              >
                {adding && <Loader2 className="w-4 h-4 animate-spin" />}
                保存并打开
              </button>
            </div>
          </form>
        )}

        {/* Main 2-column layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Sources list */}
          <aside className="lg:col-span-3 space-y-2">
            <div className="text-xs font-medium text-[var(--text-muted)] px-1">
              已保存的书源 ({sources.length})
            </div>

            {loadingSources ? (
              <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1" />
                加载书源…
              </div>
            ) : sources.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-5 text-center space-y-2">
                <p className="text-xs text-[var(--text-muted)]">
                  尚未添加任何 OPDS 书源
                </p>
                <button
                  onClick={() => setShowAddForm(true)}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  + 添加第一个书源
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                {sources.map((src) => {
                  const active = activeSource?.id === src.id;
                  return (
                    <div
                      key={src.id}
                      onClick={() => handleSelectSource(src)}
                      className={`group flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? "border-amber-600 bg-amber-600/10 text-amber-800 dark:text-amber-300"
                          : "border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-amber-600/40"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {src.name}
                        </div>
                        <div className="text-[11px] opacity-65 truncate">
                          {src.url}
                        </div>
                      </div>
                      <button
                        onClick={(e) => handleDeleteSource(e, src)}
                        className="p-1.5 rounded-lg opacity-60 hover:opacity-100 hover:text-red-500 cursor-pointer shrink-0"
                        title="删除书源"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Feed browser */}
          <section className="lg:col-span-9">
            {!activeSource ? (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-12 text-center space-y-2">
                <Rss className="w-8 h-8 text-amber-600/60 mx-auto" />
                <p className="text-sm font-medium">选择一个 OPDS 书源开始浏览</p>
                <p className="text-xs text-[var(--text-muted)]">
                  支持 Calibre-Web、Komga、Standard Ebooks、Project Gutenberg 等标准 OPDS 目录。
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden">
                {/* Feed toolbar */}
                <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {history.length > 0 && (
                      <button
                        onClick={handleGoBack}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-xs hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        返回上级
                      </button>
                    )}
                    <button
                      onClick={() => handleSelectSource(activeSource)}
                      className="text-sm font-semibold truncate hover:text-amber-700 dark:hover:text-amber-400 cursor-pointer"
                      title="回到根目录"
                    >
                      {feed?.title || activeSource.name}
                    </button>
                  </div>

                  {feed?.searchUrl && (
                    <form
                      onSubmit={handleSearch}
                      className="flex items-center gap-1.5 w-full sm:w-auto"
                    >
                      <div className="relative flex-1 sm:w-52">
                        <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="在书源中搜索…"
                          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-transparent text-xs focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loadingFeed || !searchQuery.trim()}
                        className="px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        搜索
                      </button>
                    </form>
                  )}
                </div>

                {importError && (
                  <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 text-xs">
                    {importError}
                  </div>
                )}

                {loadingFeed ? (
                  <div className="py-20 flex flex-col items-center justify-center text-[var(--text-muted)]">
                    <Loader2 className="w-6 h-6 animate-spin mb-2" />
                    <span className="text-xs">正在加载 OPDS 目录…</span>
                  </div>
                ) : feedError ? (
                  <div className="py-16 px-6 text-center space-y-2">
                    <p className="text-sm text-red-500">{feedError}</p>
                    <button
                      onClick={() => handleSelectSource(activeSource)}
                      className="text-xs underline text-[var(--text-muted)] cursor-pointer"
                    >
                      重试
                    </button>
                  </div>
                ) : !feed || feed.entries.length === 0 ? (
                  <div className="py-16 text-center text-xs text-[var(--text-muted)]">
                    此目录下暂无内容
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]/70">
                    {feed.entries.map((entry) => {
                      const isBook = entry.epubLinks.length > 0;
                      const isNav = Boolean(entry.navigationHref);
                      const importStatus = importMap[entry.id];

                      if (!isBook && isNav) {
                        return (
                          <button
                            key={entry.id}
                            onClick={() =>
                              browseFeed(activeSource, entry.navigationHref!, {
                                pushHistory: true,
                              })
                            }
                            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-amber-600/10 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                                <FolderOpen className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-medium truncate">
                                  {entry.title}
                                </div>
                                {entry.summary && (
                                  <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                                    {entry.summary}
                                  </div>
                                )}
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                          </button>
                        );
                      }

                      return (
                        <div
                          key={entry.id}
                          className="flex items-start gap-3.5 p-4"
                        >
                          <div className="w-12 sm:w-14 aspect-[2/3] rounded-lg overflow-hidden border border-[var(--border-subtle)] bg-stone-200 dark:bg-stone-800 shrink-0 flex items-center justify-center">
                            {entry.coverUrl ? (
                              <img
                                src={`/api/opds/cover?url=${encodeURIComponent(
                                  entry.coverUrl
                                )}&sourceId=${encodeURIComponent(activeSource.id)}`}
                                alt={entry.title}
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <BookOpen className="w-5 h-5 text-[var(--text-muted)] opacity-50" />
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <h3 className="text-sm font-semibold leading-snug">
                              {entry.title}
                            </h3>
                            {entry.author && (
                              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                {entry.author}
                              </p>
                            )}
                            {entry.summary && (
                              <p className="text-xs text-[var(--text-muted)] mt-1.5 line-clamp-2 leading-relaxed">
                                {entry.summary}
                              </p>
                            )}

                            <div className="mt-2.5 flex items-center gap-2">
                              {isBook ? (
                                importStatus && importStatus !== "loading" ? (
                                  <Link
                                    href={`/read/${importStatus}`}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 text-xs font-medium hover:bg-emerald-600/25"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    已导入 · 立即阅读
                                  </Link>
                                ) : (
                                  <button
                                    onClick={() => handleImportEntry(entry)}
                                    disabled={importStatus === "loading"}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 disabled:opacity-60 text-white text-xs font-medium transition-colors cursor-pointer"
                                  >
                                    {importStatus === "loading" ? (
                                      <>
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        正在导入…
                                      </>
                                    ) : (
                                      <>
                                        <Download className="w-3.5 h-3.5" />
                                        导入书架 (EPUB)
                                      </>
                                    )}
                                  </button>
                                )
                              ) : (
                                <span className="text-[11px] text-[var(--text-muted)]">
                                  暂无可用的 EPUB 下载链接
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Pagination */}
                {feed && (feed.prevUrl || feed.nextUrl) && (
                  <div className="px-4 py-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <button
                      disabled={!feed.prevUrl || loadingFeed}
                      onClick={() =>
                        feed.prevUrl &&
                        browseFeed(activeSource, feed.prevUrl, {
                          pushHistory: false,
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      上一页
                    </button>
                    <button
                      disabled={!feed.nextUrl || loadingFeed}
                      onClick={() =>
                        feed.nextUrl &&
                        browseFeed(activeSource, feed.nextUrl, {
                          pushHistory: false,
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs disabled:opacity-40 cursor-pointer"
                    >
                      下一页
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

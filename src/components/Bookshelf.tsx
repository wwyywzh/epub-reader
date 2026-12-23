"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  Rss,
  Search,
  Settings,
  Trash2,
  Upload,
  WifiOff,
  Clock,
} from "lucide-react";
import { Book } from "@/lib/types";
import { flushPendingProgress, removeCachedEpub } from "@/lib/offline-db";
import { AuthGate } from "./AuthGate";
import { SettingsModal } from "./SettingsModal";

const COVER_PALETTES = [
  "from-amber-800 to-stone-900",
  "from-emerald-800 to-teal-950",
  "from-slate-700 to-zinc-900",
  "from-rose-900 to-stone-900",
  "from-indigo-900 to-slate-950",
  "from-yellow-800 to-amber-950",
];

function getPaletteForId(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return COVER_PALETTES[Math.abs(hash) % COVER_PALETTES.length];
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRelativeTime(ts?: number | null): string {
  if (!ts) return "尚未阅读";
  const diff = Date.now() - ts;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 86_400_000 * 30) return `${Math.floor(diff / 86_400_000)} 天前`;
  return new Date(ts).toLocaleDateString("zh-CN");
}

export function Bookshelf() {
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [authLocked, setAuthLocked] = useState(false);
  const [offline, setOffline] = useState(false);

  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchBooks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/books", { cache: "no-store" });
      if (res.status === 401) {
        setAuthLocked(true);
        return;
      }
      if (!res.ok) throw new Error("加载书架失败");
      const data = await res.json();
      setBooks(data.books || []);
      setAuthLocked(false);
      setOffline(false);
    } catch {
      if (!navigator.onLine) setOffline(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBooks();
    flushPendingProgress();
    const onOnline = () => {
      setOffline(false);
      flushPendingProgress().then(() => fetchBooks());
    };
    const onOffline = () => setOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [fetchBooks]);

  async function handleUploadFiles(files: FileList | File[]) {
    const epubs = Array.from(files).filter((f) =>
      f.name.toLowerCase().endsWith(".epub")
    );
    if (epubs.length === 0) {
      setUploadError("请选择 .epub 格式的电子书文件");
      return;
    }

    setUploading(true);
    setUploadError("");
    try {
      for (const file of epubs) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/books", { method: "POST", body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `上传 ${file.name} 失败`);
        }
      }
      await fetchBooks();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleDelete(e: React.MouseEvent, book: Book) {
    e.preventDefault();
    e.stopPropagation();
    if (!window.confirm(`确定要删除《${book.title}》吗？阅读进度与笔记也将一并清除。`)) {
      return;
    }
    setDeletingId(book.id);
    try {
      const res = await fetch(`/api/books/${book.id}`, { method: "DELETE" });
      if (res.ok) {
        await removeCachedEpub(book.id);
        setBooks((prev) => prev.filter((b) => b.id !== book.id));
      }
    } finally {
      setDeletingId(null);
    }
  }

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return books;
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q)
    );
  }, [books, query]);

  const recentBook = useMemo(() => {
    if (query.trim()) return null;
    return (
      books.find((b) => (b.progress_updated_at || b.last_opened_at) != null) ??
      null
    );
  }, [books, query]);

  if (authLocked) {
    return (
      <AuthGate
        onUnlocked={() => {
          setAuthLocked(false);
          fetchBooks();
        }}
      />
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col bg-[var(--bg-paper)] safe-top safe-bottom"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer.files?.length) {
          handleUploadFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Drag overlay */}
      {dragActive && (
        <div className="fixed inset-0 z-50 bg-amber-900/20 backdrop-blur-xs border-4 border-dashed border-amber-600 flex items-center justify-center pointer-events-none">
          <div className="bg-[var(--bg-card)] px-8 py-6 rounded-2xl shadow-lg text-center">
            <Upload className="w-8 h-8 text-amber-600 mx-auto mb-2" />
            <p className="text-base font-medium">松开鼠标导入 EPUB 电子书</p>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-paper)]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-700 text-white flex items-center justify-center shrink-0 shadow-xs">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="truncate">
              <h1 className="text-base font-semibold tracking-tight leading-tight">
                墨笺阅读
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                本地书库 · {books.length} 本书
              </p>
            </div>
          </div>

          {/* Search desktop */}
          <div className="hidden md:flex items-center flex-1 max-w-sm relative">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索书名或作者…"
              className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/30"
            />
          </div>

          <div className="flex items-center gap-2">
            {offline && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-400 text-xs">
                <WifiOff className="w-3.5 h-3.5" />
                离线
              </span>
            )}

            <div className="hidden sm:flex items-center rounded-xl border border-[var(--border-subtle)] p-0.5 bg-[var(--bg-card)]">
              <button
                onClick={() => setViewMode("grid")}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-amber-600/15 text-amber-700 dark:text-amber-400"
                    : "text-[var(--text-muted)]"
                }`}
                title="网格视图"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode("list")}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === "list"
                    ? "bg-amber-600/15 text-amber-700 dark:text-amber-400"
                    : "text-[var(--text-muted)]"
                }`}
                title="列表视图"
              >
                <List className="w-4 h-4" />
              </button>
            </div>

            <a
              href="/eink"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-black/5 dark:hover:bg-white/10 text-xs sm:text-sm font-medium transition-colors"
              title="Kindle / 墨水屏极简阅读模式"
            >
              <span>墨水屏版</span>
            </a>

            <Link
              href="/opds"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-black/5 dark:hover:bg-white/10 text-xs sm:text-sm font-medium transition-colors"
              title="OPDS 书库集成"
            >
              <Rss className="w-4 h-4 text-amber-600" />
              <span className="hidden sm:inline">OPDS</span>
            </Link>

            <button
              onClick={() => setSettingsOpen(true)}
              className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="AI 与系统设置"
            >
              <Settings className="w-4 h-4" />
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".epub"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleUploadFiles(e.target.files);
              }}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer shadow-xs"
            >
              {uploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">导入 EPUB</span>
              <span className="sm:hidden">导入</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Mobile search */}
        <div className="md:hidden relative">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索书名或作者…"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/30"
          />
        </div>

        {uploadError && (
          <div className="px-4 py-3 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 text-sm flex items-center justify-between">
            <span>{uploadError}</span>
            <button
              onClick={() => setUploadError("")}
              className="text-xs underline cursor-pointer"
            >
              关闭
            </button>
          </div>
        )}

        {/* Continue Reading Hero */}
        {recentBook && (
          <section>
            <div className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2.5 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              继续阅读
            </div>
            <Link
              href={`/read/${recentBook.id}`}
              className="group flex items-center gap-4 sm:gap-6 p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-amber-600/50 transition-all shadow-xs"
            >
              <div className="w-16 sm:w-20 aspect-[2/3] rounded-lg overflow-hidden shrink-0 shadow-sm bg-stone-200 dark:bg-stone-800">
                {recentBook.cover_path ? (
                  <img
                    src={`/api/books/${recentBook.id}/cover`}
                    alt={recentBook.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div
                    className={`w-full h-full bg-gradient-to-br ${getPaletteForId(
                      recentBook.id
                    )} p-2 flex flex-col justify-end text-white`}
                  >
                    <span className="text-[10px] font-serif leading-tight line-clamp-3">
                      {recentBook.title}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <h2 className="text-base sm:text-lg font-semibold truncate group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors">
                  {recentBook.title}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] truncate mt-0.5">
                  {recentBook.author}
                  {recentBook.chapter_title ? ` · ${recentBook.chapter_title}` : ""}
                </p>

                <div className="mt-3 flex items-center gap-3">
                  <div className="flex-1 h-1.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-amber-600 rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.round(recentBook.percentage || 0))}%`,
                      }}
                    />
                  </div>
                  <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
                    {Math.round(recentBook.percentage || 0)}%
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-1.5">
                  上次同步：{formatRelativeTime(recentBook.progress_updated_at || recentBook.last_opened_at)}
                </p>
              </div>
            </Link>
          </section>
        )}

        {/* Library Grid / List */}
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center text-[var(--text-muted)]">
            <Loader2 className="w-6 h-6 animate-spin mb-2" />
            <span className="text-sm">正在加载书架…</span>
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="py-20 px-6 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] text-center">
            <div className="w-14 h-14 rounded-2xl bg-amber-600/10 text-amber-700 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
              <Upload className="w-7 h-7" />
            </div>
            <h2 className="text-base font-semibold">
              {books.length === 0 ? "书架还是空的" : "没有找到匹配的书籍"}
            </h2>
            <p className="text-sm text-[var(--text-muted)] mt-1 max-w-sm mx-auto">
              {books.length === 0
                ? "点击右上角「导入 EPUB」或直接将 .epub 文件拖拽到此页面，即可在手机和电脑同步阅读。"
                : "尝试更换搜索关键词。"}
            </p>
            {books.length === 0 && (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                导入第一本电子书
              </button>
            )}
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6">
            {filteredBooks.map((book) => {
              const pct = Math.min(100, Math.round(book.percentage || 0));
              return (
                <Link
                  key={book.id}
                  href={`/read/${book.id}`}
                  className="group relative flex flex-col"
                >
                  <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xs group-hover:shadow-md group-hover:-translate-y-0.5 transition-all">
                    {book.cover_path ? (
                      <img
                        src={`/api/books/${book.id}/cover`}
                        alt={book.title}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${getPaletteForId(
                          book.id
                        )} p-4 flex flex-col justify-between text-white`}
                      >
                        <div className="w-6 h-0.5 bg-white/40 rounded-full" />
                        <div>
                          <h3 className="font-serif text-sm sm:text-base font-semibold leading-snug line-clamp-4">
                            {book.title}
                          </h3>
                          <p className="text-[11px] text-white/75 mt-2 truncate">
                            {book.author}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Progress bar at bottom of cover */}
                    {pct > 0 && (
                      <div className="absolute bottom-0 inset-x-0 h-1 bg-black/30">
                        <div
                          className="h-full bg-amber-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}

                    {/* Delete button */}
                    <button
                      onClick={(e) => handleDelete(e, book)}
                      disabled={deletingId === book.id}
                      className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 sm:transition-opacity hover:bg-red-600 cursor-pointer"
                      title="删除书籍"
                    >
                      {deletingId === book.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="mt-2.5 px-0.5">
                    <h3 className="text-sm font-medium leading-snug line-clamp-2 group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors">
                      {book.title}
                    </h3>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-[var(--text-muted)]">
                      <span className="truncate">{book.author}</span>
                      <span className="shrink-0 tabular-nums">
                        {pct > 0 ? `${pct}%` : formatFileSize(book.file_size)}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden">
            {filteredBooks.map((book) => {
              const pct = Math.min(100, Math.round(book.percentage || 0));
              return (
                <Link
                  key={book.id}
                  href={`/read/${book.id}`}
                  className="flex items-center gap-4 p-3.5 hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                >
                  <div className="w-11 aspect-[2/3] rounded-md overflow-hidden shrink-0 border border-[var(--border-subtle)]">
                    {book.cover_path ? (
                      <img
                        src={`/api/books/${book.id}/cover`}
                        alt={book.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${getPaletteForId(
                          book.id
                        )}`}
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-medium truncate">{book.title}</h3>
                    <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                      {book.author} · {formatFileSize(book.file_size)}
                    </p>
                  </div>
                  <div className="text-right shrink-0 hidden sm:block">
                    <div className="text-xs font-medium tabular-nums">{pct}%</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {formatRelativeTime(book.progress_updated_at || book.last_opened_at)}
                    </div>
                  </div>
                  <button
                    onClick={(e) => handleDelete(e, book)}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                    title="删除书籍"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </Link>
              );
            })}
          </div>
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}

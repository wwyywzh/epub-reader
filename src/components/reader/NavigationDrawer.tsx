"use client";

import { useState } from "react";
import {
  Bookmark as BookmarkIcon,
  Highlighter,
  List,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Bookmark, Highlight, SearchMatch } from "@/lib/types";

export interface TocEntry {
  id: string;
  href: string;
  label: string;
  subitems?: TocEntry[];
}

export type NavTab = "toc" | "bookmarks" | "highlights" | "search";

interface NavigationDrawerProps {
  open: boolean;
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onClose: () => void;
  bookId: string;
  toc: TocEntry[];
  currentHref: string;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  onNavigate: (target: string) => void;
  onDeleteBookmark: (id: string) => void;
  onDeleteHighlight: (id: string) => void;
  onUpdateHighlightNote: (id: string, note: string) => void;
}

const HIGHLIGHT_DOT: Record<string, string> = {
  yellow: "bg-amber-300",
  green: "bg-emerald-300",
  blue: "bg-sky-300",
  pink: "bg-rose-300",
};

export function NavigationDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  bookId,
  toc,
  currentHref,
  bookmarks,
  highlights,
  onNavigate,
  onDeleteBookmark,
  onDeleteHighlight,
  onUpdateHighlightNote,
}: NavigationDrawerProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState("");

  if (!open) return null;

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setHasSearched(true);
    try {
      const res = await fetch(
        `/api/books/${bookId}/search?q=${encodeURIComponent(searchQuery.trim())}`
      );
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data.matches || []);
      }
    } finally {
      setSearching(false);
    }
  }

  function normalizeHref(href: string): string {
    const raw = href.split("#")[0].split("?")[0];
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // keep raw
    }
    const parts: string[] = [];
    for (const seg of decoded.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    return parts.join("/");
  }

  function hrefsMatch(current: string, item: string): boolean {
    const a = normalizeHref(current);
    const b = normalizeHref(item);
    if (!a || !b) return false;
    return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
  }

  function renderTocItems(items: TocEntry[], depth = 0) {
    return items.map((item, idx) => {
      const isActive = Boolean(
        currentHref && item.href && hrefsMatch(currentHref, item.href)
      );
      return (
        <div key={`${item.id || item.href}-${idx}`}>
          <button
            onClick={() => {
              onNavigate(item.href);
              onClose();
            }}
            style={{ paddingLeft: `${14 + depth * 14}px` }}
            className={`w-full text-left pr-4 py-2.5 text-sm border-b border-[var(--border-subtle)]/50 transition-colors cursor-pointer ${
              isActive
                ? "text-amber-700 dark:text-amber-400 font-medium bg-amber-600/8"
                : "hover:bg-black/4 dark:hover:bg-white/5"
            }`}
          >
            <span className="line-clamp-2">{item.label.trim()}</span>
          </button>
          {item.subitems && item.subitems.length > 0 && (
            <div>{renderTocItems(item.subitems, depth + 1)}</div>
          )}
        </div>
      );
    });
  }

  return (
    <div className="fixed inset-0 z-40 flex">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <aside className="relative z-10 w-[86vw] max-w-sm h-full bg-[var(--bg-card)] text-[var(--text-ink)] border-r border-[var(--border-subtle)] shadow-2xl flex flex-col safe-top safe-bottom">
        {/* Tabs header */}
        <div className="flex items-center justify-between px-3 pt-3 pb-2 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "toc", label: "目录", icon: List },
                {
                  id: "bookmarks",
                  label: `书签`,
                  count: bookmarks.length,
                  icon: BookmarkIcon,
                },
                {
                  id: "highlights",
                  label: `笔记`,
                  count: highlights.length,
                  icon: Highlighter,
                },
                { id: "search", label: "搜索", icon: Search },
              ] as Array<{
                id: NavTab;
                label: string;
                count?: number;
                icon: typeof List;
              }>
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-amber-600/15 text-amber-700 dark:text-amber-400"
                      : "text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/10"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {typeof tab.count === "number" && tab.count > 0 && (
                    <span className="text-[10px] opacity-75">{tab.count}</span>
                  )}
                </button>
              );
            })}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === "toc" && (
            <div>
              {toc.length === 0 ? (
                <p className="p-8 text-center text-sm text-[var(--text-muted)]">
                  此书未包含目录信息
                </p>
              ) : (
                renderTocItems(toc)
              )}
            </div>
          )}

          {activeTab === "bookmarks" && (
            <div className="divide-y divide-[var(--border-subtle)]/60">
              {bookmarks.length === 0 ? (
                <p className="p-8 text-center text-sm text-[var(--text-muted)]">
                  暂无书签，点击顶部书签图标即可添加。
                </p>
              ) : (
                bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="flex items-start justify-between gap-2 px-4 py-3 hover:bg-black/3 dark:hover:bg-white/5"
                  >
                    <button
                      onClick={() => {
                        onNavigate(bm.cfi);
                        onClose();
                      }}
                      className="flex-1 text-left cursor-pointer"
                    >
                      <div className="text-sm font-medium line-clamp-2">
                        {bm.label}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-1">
                        {Math.round(bm.percentage)}% ·{" "}
                        {new Date(bm.created_at).toLocaleString("zh-CN", {
                          month: "numeric",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </button>
                    <button
                      onClick={() => onDeleteBookmark(bm.id)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                      title="删除书签"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === "highlights" && (
            <div className="divide-y divide-[var(--border-subtle)]/60">
              {highlights.length === 0 ? (
                <p className="p-8 text-center text-sm text-[var(--text-muted)]">
                  暂无划线与笔记，在正文中选中文字即可高亮或添加批注。
                </p>
              ) : (
                highlights.map((hl) => (
                  <div key={hl.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        onClick={() => {
                          onNavigate(hl.cfi_range);
                          onClose();
                        }}
                        className="flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 mb-1">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${
                              HIGHLIGHT_DOT[hl.color] || "bg-amber-300"
                            }`}
                          />
                          <span className="text-[11px] text-[var(--text-muted)] truncate">
                            {hl.chapter_title || "正文摘录"}
                          </span>
                        </div>
                        <blockquote className="text-xs leading-relaxed border-l-2 border-amber-500/60 pl-2.5 line-clamp-4">
                          {hl.text}
                        </blockquote>
                      </button>
                      <button
                        onClick={() => onDeleteHighlight(hl.id)}
                        className="p-1 text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                        title="删除划线"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {editingNoteId === hl.id ? (
                      <div className="space-y-1.5">
                        <textarea
                          rows={2}
                          value={editingNoteText}
                          onChange={(e) => setEditingNoteText(e.target.value)}
                          placeholder="输入你的想法或批注…"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-transparent text-xs focus:outline-none focus:ring-1 focus:ring-amber-600"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            onClick={() => setEditingNoteId(null)}
                            className="px-2 py-1 text-[11px] text-[var(--text-muted)] cursor-pointer"
                          >
                            取消
                          </button>
                          <button
                            onClick={() => {
                              onUpdateHighlightNote(hl.id, editingNoteText);
                              setEditingNoteId(null);
                            }}
                            className="px-2.5 py-1 rounded-md bg-amber-700 text-white text-[11px] cursor-pointer"
                          >
                            保存
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        {hl.note ? (
                          <p className="text-xs text-[var(--text-muted)] bg-black/[0.03] dark:bg-white/[0.05] px-2.5 py-1.5 rounded-lg flex-1">
                            {hl.note}
                          </p>
                        ) : (
                          <span />
                        )}
                        <button
                          onClick={() => {
                            setEditingNoteId(hl.id);
                            setEditingNoteText(hl.note || "");
                          }}
                          className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline shrink-0 cursor-pointer"
                        >
                          {hl.note ? "编辑笔记" : "+ 写笔记"}
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === "search" && (
            <div className="p-4 space-y-4">
              <form onSubmit={handleSearch} className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="全书关键词搜索…"
                  className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
                />
                <button
                  type="submit"
                  disabled={searching || !searchQuery.trim()}
                  className="px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
                >
                  {searching ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    "搜索"
                  )}
                </button>
              </form>

              {hasSearched && !searching && searchResults.length === 0 && (
                <p className="text-center text-xs text-[var(--text-muted)] py-8">
                  未找到包含「{searchQuery}」的内容
                </p>
              )}

              <div className="space-y-2">
                {searchResults.map((match, idx) => (
                  <button
                    key={`${match.href}-${idx}`}
                    onClick={() => {
                      onNavigate(match.href);
                      onClose();
                    }}
                    className="w-full text-left p-3 rounded-xl border border-[var(--border-subtle)] hover:border-amber-600/50 transition-colors cursor-pointer"
                  >
                    <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400 mb-1">
                      {match.chapterTitle}
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                      {match.excerpt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

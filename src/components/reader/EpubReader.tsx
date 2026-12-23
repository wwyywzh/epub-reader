"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  BookmarkCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Headphones,
  List,
  Loader2,
  Search,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import type BookType from "epubjs/types/book";
import type RenditionType from "epubjs/types/rendition";
import type { NavItem } from "epubjs/types/navigation";
import {
  Book,
  Bookmark,
  DEFAULT_READER_SETTINGS,
  Highlight,
  HighlightColor,
  ReaderSettings,
  ReadingProgress,
} from "@/lib/types";
import {
  cacheEpub,
  getCachedEpub,
  getLocalProgress,
  saveLocalProgress,
} from "@/lib/offline-db";
import { AuthGate } from "../AuthGate";
import { SettingsModal } from "../SettingsModal";
import { AppearancePanel } from "./AppearancePanel";
import { NavTab, NavigationDrawer, TocEntry } from "./NavigationDrawer";
import { AiDrawer, PendingAiAction } from "./AiDrawer";
import { TtsPlayerBar } from "./TtsPlayerBar";

interface EpubReaderProps {
  bookId: string;
}

const THEME_STYLES: Record<
  ReaderSettings["theme"],
  { bg: string; fg: string; link: string; chromeBg: string; border: string }
> = {
  light: {
    bg: "#ffffff",
    fg: "#1c1917",
    link: "#b45309",
    chromeBg: "rgba(255,255,255,0.94)",
    border: "#e7e5e4",
  },
  sepia: {
    bg: "#f4ecd8",
    fg: "#433422",
    link: "#9a3412",
    chromeBg: "rgba(244,236,216,0.95)",
    border: "#dfd2b5",
  },
  dark: {
    bg: "#161618",
    fg: "#e4e4e7",
    link: "#f59e0b",
    chromeBg: "rgba(24,24,27,0.94)",
    border: "#2e2e34",
  },
};

const FONT_STACKS: Record<ReaderSettings["fontFamily"], string> = {
  serif:
    '"Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, "Times New Roman", serif',
  sans: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif',
  system:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
};

const HIGHLIGHT_FILLS: Record<HighlightColor, string> = {
  yellow: "rgba(250, 204, 21, 0.35)",
  green: "rgba(74, 222, 128, 0.32)",
  blue: "rgba(96, 165, 250, 0.32)",
  pink: "rgba(251, 113, 133, 0.32)",
};

function mapToc(items: NavItem[] | undefined): TocEntry[] {
  if (!items) return [];
  return items.map((item) => ({
    id: item.id,
    href: item.href,
    label: item.label,
    subitems: item.subitems ? mapToc(item.subitems) : [],
  }));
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

function findChapterLabel(toc: TocEntry[], href: string): string {
  if (!href) return "";
  const target = normalizeHref(href);
  if (!target) return "";
  for (const item of toc) {
    if (item.href) {
      const candidate = normalizeHref(item.href);
      if (
        candidate &&
        (target === candidate ||
          target.endsWith(`/${candidate}`) ||
          candidate.endsWith(`/${target}`))
      ) {
        return item.label.trim();
      }
    }
    if (item.subitems?.length) {
      const found = findChapterLabel(item.subitems, href);
      if (found) return found;
    }
  }
  return "";
}

export function EpubReader({ bookId }: EpubReaderProps) {
  const [authLocked, setAuthLocked] = useState(false);
  const [bookMeta, setBookMeta] = useState<Book | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [settings, setSettings] = useState<ReaderSettings>(
    DEFAULT_READER_SETTINGS
  );
  const [toc, setToc] = useState<TocEntry[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);

  const [currentCfi, setCurrentCfi] = useState("");
  const [currentHref, setCurrentHref] = useState("");
  const [chapterTitle, setChapterTitle] = useState("");
  const [spineIndex, setSpineIndex] = useState(0);
  const [percentage, setPercentage] = useState(0);
  const [locationsReady, setLocationsReady] = useState(false);

  const [barsVisible, setBarsVisible] = useState(true);
  const [syncState, setSyncState] = useState<"synced" | "syncing" | "offline">(
    "synced"
  );
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Panels
  const [navOpen, setNavOpen] = useState(false);
  const [navTab, setNavTab] = useState<NavTab>("toc");
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [ttsOpen, setTtsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [pageSyncVersion, setPageSyncVersion] = useState(0);
  const [pendingAiAction, setPendingAiAction] =
    useState<PendingAiAction | null>(null);

  // Text selection popover
  const [selection, setSelection] = useState<{
    cfiRange: string;
    text: string;
  } | null>(null);

  // Refs for epubjs lifecycle
  const viewerRef = useRef<HTMLDivElement>(null);
  const epubBookRef = useRef<BookType | null>(null);
  const renditionRef = useRef<RenditionType | null>(null);
  const tocRef = useRef<TocEntry[]>([]);
  const currentCfiRef = useRef("");
  const chapterTitleRef = useRef("");
  const ttsDrivingUntilRef = useRef(0);
  const latestProgressRef = useRef<{
    cfi: string;
    percentage: number;
    chapter_title: string;
    spine_index: number;
    updated_at: number;
  } | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsRef = useRef(settings);
  const highlightsRef = useRef(highlights);
  const appliedHighlightCfisRef = useRef<Set<string>>(new Set());

  settingsRef.current = settings;
  highlightsRef.current = highlights;

  const applyThemeToRendition = useCallback(
    (rendition: RenditionType, s: ReaderSettings) => {
      const t = THEME_STYLES[s.theme];
      const font = FONT_STACKS[s.fontFamily];

      const contents = rendition.getContents() as unknown as Array<{
        document?: Document;
      }>;
      contents?.forEach((c) => {
        c.document?.getElementById("epubjs-inserted-css-default")?.replaceChildren();
      });

      rendition.themes.default({
        html: {
          background: `${t.bg} !important`,
        },
        body: {
          background: `${t.bg} !important`,
          color: `${t.fg} !important`,
          "font-family": `${font} !important`,
          "font-size": `${s.fontSize}px !important`,
          "line-height": `${s.lineHeight} !important`,
          "padding-top": "12px !important",
          "padding-bottom": "24px !important",
          "-webkit-font-smoothing": "antialiased",
        },
        "p, div, span, li, blockquote": {
          color: `${t.fg} !important`,
          "line-height": `${s.lineHeight} !important`,
        },
        a: {
          color: `${t.link} !important`,
        },
        img: {
          "max-width": "100% !important",
          height: "auto !important",
        },
      });

      rendition.themes.override("font-size", `${s.fontSize}px`, true);
      rendition.themes.override("line-height", String(s.lineHeight), true);
      rendition.themes.override("font-family", font, true);
      rendition.themes.override("color", t.fg, true);
      rendition.themes.override("background", t.bg, true);
    },
    []
  );

  const syncHighlightsToRendition = useCallback(
    (rendition: RenditionType, list: Highlight[]) => {
      for (const hl of list) {
        if (appliedHighlightCfisRef.current.has(hl.cfi_range)) continue;
        try {
          rendition.annotations.highlight(
            hl.cfi_range,
            { id: hl.id },
            () => {
              setNavTab("highlights");
              setNavOpen(true);
            },
            "inkleaf-hl",
            {
              fill: HIGHLIGHT_FILLS[hl.color] || HIGHLIGHT_FILLS.yellow,
              "fill-opacity": "1",
              "mix-blend-mode": "multiply",
            }
          );
          appliedHighlightCfisRef.current.add(hl.cfi_range);
        } catch {
          // ignore invalid CFI ranges
        }
      }
    },
    []
  );

  const pushProgressNow = useCallback(
    async (
      payload: {
        cfi: string;
        percentage: number;
        chapter_title: string;
        spine_index: number;
        updated_at: number;
      },
      keepalive = false
    ) => {
      await saveLocalProgress({
        bookId,
        ...payload,
        synced: 0,
      });

      if (!navigator.onLine) {
        setSyncState("offline");
        return;
      }

      setSyncState("syncing");
      try {
        const res = await fetch(`/api/books/${bookId}/progress`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          keepalive,
        });
        if (res.ok) {
          await saveLocalProgress({ bookId, ...payload, synced: 1 });
          setSyncState("synced");
        } else {
          setSyncState("offline");
        }
      } catch {
        setSyncState("offline");
      }
    },
    [bookId]
  );

  const scheduleProgressSync = useCallback(
    (payload: {
      cfi: string;
      percentage: number;
      chapter_title: string;
      spine_index: number;
    }) => {
      const record = { ...payload, updated_at: Date.now() };
      latestProgressRef.current = record;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        pushProgressNow(record);
      }, 800);
    },
    [pushProgressNow]
  );

  // Flush progress on page hide / tab switch (important for mobile)
  useEffect(() => {
    const flush = () => {
      if (latestProgressRef.current) {
        pushProgressNow(latestProgressRef.current, true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [pushProgressNow]);

  const mountRendition = useCallback(
    (
      book: BookType,
      initialCfi: string | undefined,
      s: ReaderSettings
    ) => {
      if (!viewerRef.current) return;
      if (renditionRef.current) {
        try {
          renditionRef.current.destroy();
        } catch {
          // ignore
        }
        renditionRef.current = null;
      }
      viewerRef.current.innerHTML = "";
      appliedHighlightCfisRef.current.clear();

      const isScrolled = s.flow === "scrolled";
      const rendition = book.renderTo(viewerRef.current, {
        width: "100%",
        height: "100%",
        flow: isScrolled ? "scrolled-doc" : "paginated",
        spread: isScrolled ? "none" : s.spread,
        // Required so WebKit/iOS Safari fires click/touch/keydown listeners inside the iframe.
        // Untrusted EPUB <script> tags are stripped via book.spine.hooks.content on book load.
        allowScriptedContent: true,
      });

      renditionRef.current = rendition;
      applyThemeToRendition(rendition, s);

      // Register relocated handler
      rendition.on("relocated", (location: {
        start?: { cfi?: string; href?: string; index?: number; percentage?: number };
      }) => {
        const start = location?.start;
        if (!start?.cfi) return;
        currentCfiRef.current = start.cfi;
        setCurrentCfi(start.cfi);

        const href = start.href || "";
        setCurrentHref(href);
        const label = findChapterLabel(tocRef.current, href);
        if (label) {
          chapterTitleRef.current = label;
          setChapterTitle(label);
        }

        const sIdx = typeof start.index === "number" ? start.index : 0;
        setSpineIndex(sIdx);

        let pct = 0;
        if (book.locations && book.locations.length() > 0) {
          const locPct = book.locations.percentageFromCfi(start.cfi);
          if (typeof locPct === "number" && Number.isFinite(locPct)) {
            pct = Math.round(locPct * 1000) / 10;
          }
        } else if (typeof start.percentage === "number" && start.percentage > 0) {
          pct = Math.round(start.percentage * 1000) / 10;
        } else {
          // Fallback estimate from spine index
          const spineItems = (book.spine as unknown as { items?: unknown[] })?.items;
          const total = spineItems?.length || 1;
          pct = Math.round(((sIdx + 1) / total) * 1000) / 10;
        }
        setPercentage(pct);

        scheduleProgressSync({
          cfi: start.cfi,
          percentage: pct,
          chapter_title: label || chapterTitleRef.current,
          spine_index: sIdx,
        });

        if (Date.now() > ttsDrivingUntilRef.current) {
          setPageSyncVersion((v) => v + 1);
        }
      });

      // Text selection handler
      rendition.on(
        "selected",
        (cfiRange: string, contents: { window: Window }) => {
          const text = contents.window.getSelection()?.toString()?.trim() || "";
          if (text.length > 0) {
            setSelection({ cfiRange, text });
          }
        }
      );

      // Attach keyboard, touch swipe, iOS-safe tap & desktop click inside rendered iframe
      rendition.on(
        "rendered",
        (
          _section: unknown,
          view: {
            document?: Document;
            window?: Window;
            iframe?: HTMLIFrameElement;
          }
        ) => {
          const doc = view?.document;
          const win = view?.window;
          if (!doc || !win) return;

          // Prevent duplicate listener binding if epubjs re-emits rendered for same doc
          const flaggedDoc = doc as Document & { __inkleafBound?: boolean };
          if (flaggedDoc.__inkleafBound) {
            syncHighlightsToRendition(rendition, highlightsRef.current);
            return;
          }
          flaggedDoc.__inkleafBound = true;

          let touchStartScreenX = 0;
          let touchStartScreenY = 0;
          let touchStartTime = 0;
          let touchMoved = false;
          let lastTouchHandledAt = 0;

          const computeViewportRatio = (clientX: number, screenX?: number): number => {
            const containerEl = viewerRef.current;
            const iframeEl = view?.iframe;
            if (containerEl && iframeEl) {
              const containerRect = containerEl.getBoundingClientRect();
              const iframeRect = iframeEl.getBoundingClientRect();
              const parentX = iframeRect.left + clientX;
              if (containerRect.width > 0) {
                const r = (parentX - containerRect.left) / containerRect.width;
                if (Number.isFinite(r) && r >= -0.05 && r <= 1.05) {
                  return Math.max(0, Math.min(1, r));
                }
              }
            }
            if (typeof screenX === "number" && window.innerWidth > 0) {
              return Math.max(0, Math.min(1, screenX / window.innerWidth));
            }
            return 0.5;
          };

          const handleZoneTap = (clientX: number, screenX?: number) => {
            setSelection(null);
            if (settingsRef.current.flow !== "paginated") {
              setBarsVisible((v) => !v);
              return;
            }
            const ratio = computeViewportRatio(clientX, screenX);
            if (ratio < 0.3) {
              rendition.prev();
            } else if (ratio > 0.7) {
              rendition.next();
            } else {
              setBarsVisible((v) => !v);
            }
          };

          doc.addEventListener(
            "touchstart",
            (e: TouchEvent) => {
              if (e.touches.length === 1) {
                touchStartScreenX = e.touches[0].screenX;
                touchStartScreenY = e.touches[0].screenY;
                touchStartTime = Date.now();
                touchMoved = false;
              }
            },
            { passive: true }
          );

          doc.addEventListener(
            "touchmove",
            (e: TouchEvent) => {
              if (e.touches.length !== 1) return;
              const dx = Math.abs(e.touches[0].screenX - touchStartScreenX);
              const dy = Math.abs(e.touches[0].screenY - touchStartScreenY);
              if (dx > 12 || dy > 12) {
                touchMoved = true;
              }
            },
            { passive: true }
          );

          doc.addEventListener(
            "touchend",
            (e: TouchEvent) => {
              if (e.changedTouches.length !== 1) return;
              const target = e.target as HTMLElement | null;
              if (target?.closest("a")) return;

              const touch = e.changedTouches[0];
              const dx = touch.screenX - touchStartScreenX;
              const dy = touch.screenY - touchStartScreenY;
              const dt = Date.now() - touchStartTime;

              // Check text selection (user may be dragging selection handles)
              const selText = win.getSelection()?.toString()?.trim();
              if (selText) return;

              // 1. Horizontal swipe in paginated mode
              if (
                settingsRef.current.flow === "paginated" &&
                Math.abs(dx) > 40 &&
                Math.abs(dx) > Math.abs(dy) * 1.25
              ) {
                lastTouchHandledAt = Date.now();
                if (dx < 0) rendition.next();
                else rendition.prev();
                return;
              }

              // 2. Direct tap detection (reliable on iPhone Safari where click may not fire)
              if (!touchMoved && Math.abs(dx) < 14 && Math.abs(dy) < 14 && dt < 400) {
                lastTouchHandledAt = Date.now();
                handleZoneTap(touch.clientX, touch.screenX);
              }
            },
            { passive: true }
          );

          doc.addEventListener("click", (e: MouseEvent) => {
            // Skip synthetic click fired right after touch handling
            if (Date.now() - lastTouchHandledAt < 500) return;

            const selText = win.getSelection()?.toString()?.trim();
            if (selText) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest("a")) return;

            handleZoneTap(e.clientX, e.screenX);
          });

          doc.addEventListener("keydown", (e: KeyboardEvent) => {
            if (
              e.key === "ArrowRight" ||
              e.key === "PageDown" ||
              (e.key === " " && !e.shiftKey)
            ) {
              e.preventDefault();
              rendition.next();
            } else if (
              e.key === "ArrowLeft" ||
              e.key === "PageUp" ||
              (e.key === " " && e.shiftKey)
            ) {
              e.preventDefault();
              rendition.prev();
            } else if (e.key === "Escape") {
              setNavOpen(false);
              setAiOpen(false);
              setAppearanceOpen(false);
              setSelection(null);
            }
          });

          syncHighlightsToRendition(rendition, highlightsRef.current);
        }
      );

      if (initialCfi) {
        rendition.display(initialCfi).catch(() => rendition.display());
      } else {
        rendition.display();
      }
    },
    [applyThemeToRendition, scheduleProgressSync, syncHighlightsToRendition]
  );

  // Initial load: fetch metadata + settings + EPUB binary
  useEffect(() => {
    let cancelled = false;

    async function init() {
      setLoading(true);
      setError("");

      try {
        const [metaRes, settingsRes] = await Promise.all([
          fetch(`/api/books/${bookId}`, { cache: "no-store" }),
          fetch("/api/settings", { cache: "no-store" }),
        ]);

        if (metaRes.status === 401 || settingsRes.status === 401) {
          if (!cancelled) setAuthLocked(true);
          return;
        }

        if (!metaRes.ok) {
          throw new Error("无法加载书籍信息");
        }

        const metaData: {
          book: Book;
          progress: ReadingProgress | null;
          bookmarks: Bookmark[];
          highlights: Highlight[];
        } = await metaRes.json();

        const settingsData = settingsRes.ok ? await settingsRes.json() : null;
        const loadedSettings: ReaderSettings = settingsData?.reader
          ? { ...DEFAULT_READER_SETTINGS, ...settingsData.reader }
          : DEFAULT_READER_SETTINGS;

        if (cancelled) return;
        setBookMeta(metaData.book);
        setBookmarks(metaData.bookmarks || []);
        setHighlights(metaData.highlights || []);
        setSettings(loadedSettings);

        // Determine latest progress between server SQLite & local IndexedDB
        const localProg = await getLocalProgress(bookId);
        const serverProg = metaData.progress;

        let startCfi: string | undefined;
        let startSpineIndex: number | undefined;
        let initialTitle = "";
        if (serverProg && localProg) {
          if (serverProg.updated_at >= localProg.updated_at) {
            startCfi = serverProg.cfi;
            startSpineIndex = serverProg.spine_index;
            initialTitle = serverProg.chapter_title || "";
            if (
              serverProg.cfi !== localProg.cfi &&
              serverProg.updated_at - localProg.updated_at > 5000
            ) {
              setSyncNotice(
                `已同步另一设备的最新进度（${Math.round(serverProg.percentage)}%）`
              );
              setTimeout(() => setSyncNotice(null), 4500);
            }
          } else {
            startCfi = localProg.cfi;
            startSpineIndex = localProg.spine_index;
            initialTitle = localProg.chapter_title || "";
            // Push newer local offline progress to server
            pushProgressNow({
              cfi: localProg.cfi,
              percentage: localProg.percentage,
              chapter_title: localProg.chapter_title,
              spine_index: localProg.spine_index,
              updated_at: localProg.updated_at,
            });
          }
        } else if (serverProg) {
          startCfi = serverProg.cfi;
          startSpineIndex = serverProg.spine_index;
          initialTitle = serverProg.chapter_title || "";
        } else if (localProg) {
          startCfi = localProg.cfi;
          startSpineIndex = localProg.spine_index;
          initialTitle = localProg.chapter_title || "";
        }
        if (initialTitle) {
          chapterTitleRef.current = initialTitle;
          setChapterTitle(initialTitle);
        }

        // Load EPUB binary (IndexedDB cache first, then server)
        let epubData = await getCachedEpub(bookId);
        if (!epubData) {
          const fileRes = await fetch(`/api/books/${bookId}/file`);
          if (!fileRes.ok) throw new Error("无法下载 EPUB 文件");
          epubData = await fileRes.arrayBuffer();
          await cacheEpub(bookId, epubData);
        }

        if (cancelled) return;

        const ePub = (await import("epubjs")).default;
        const book = ePub(epubData);
        epubBookRef.current = book;

        await book.ready;
        if (cancelled) {
          book.destroy();
          return;
        }

        // Strip any untrusted <script> tags from EPUB content so allowScriptedContent stays safe
        const spineHooks = (
          book.spine as unknown as {
            hooks?: { content?: { register: (fn: (doc: Document) => void) => void } };
          }
        )?.hooks;
        spineHooks?.content?.register((doc: Document) => {
          doc.querySelectorAll("script").forEach((el) => el.remove());
        });

        const nav = await book.loaded.navigation;
        const mappedToc = mapToc(nav?.toc);
        tocRef.current = mappedToc;
        setToc(mappedToc);

        // If the latest progress came from E-Ink mode ("eink:ch:X:p:Y"),
        // resolve the matching spine section href so epub.js opens the right chapter.
        let initialTarget = startCfi;
        if (startCfi?.startsWith("eink:")) {
          const spineItem =
            typeof startSpineIndex === "number"
              ? (book.spine.get(startSpineIndex) as { href?: string } | null)
              : null;
          initialTarget = spineItem?.href || undefined;
        }

        mountRendition(book, initialTarget, loadedSettings);
        setLoading(false);

        // Generate locations in background for accurate percentage & slider
        book.locations
          .generate(1200)
          .then(() => {
            if (cancelled) return;
            setLocationsReady(true);
            if (currentCfiRef.current) {
              const p = book.locations.percentageFromCfi(currentCfiRef.current);
              if (typeof p === "number" && Number.isFinite(p)) {
                setPercentage(Math.round(p * 1000) / 10);
              }
            }
          })
          .catch(() => {});
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "打开书籍失败");
          setLoading(false);
        }
      }
    }

    init();

    return () => {
      cancelled = true;
      if (renditionRef.current) {
        try {
          renditionRef.current.destroy();
        } catch {
          // ignore
        }
        renditionRef.current = null;
      }
      if (epubBookRef.current) {
        try {
          epubBookRef.current.destroy();
        } catch {
          // ignore
        }
        epubBookRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  // Global keyboard shortcuts when focus is outside iframe
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) {
        return;
      }
      if (
        e.key === "ArrowRight" ||
        e.key === "PageDown" ||
        (e.key === " " && !e.shiftKey && tag !== "BUTTON" && tag !== "A")
      ) {
        e.preventDefault();
        renditionRef.current?.next();
      } else if (
        e.key === "ArrowLeft" ||
        e.key === "PageUp" ||
        (e.key === " " && e.shiftKey && tag !== "BUTTON" && tag !== "A")
      ) {
        e.preventDefault();
        renditionRef.current?.prev();
      } else if (e.key === "Escape") {
        setNavOpen(false);
        setAiOpen(false);
        setAppearanceOpen(false);
        setSelection(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Update appearance settings
  async function handleUpdateSettings(patch: Partial<ReaderSettings>) {
    const next = { ...settings, ...patch };
    const needRemount =
      patch.flow !== undefined && patch.flow !== settings.flow ||
      patch.spread !== undefined && patch.spread !== settings.spread;

    setSettings(next);

    if (needRemount && epubBookRef.current) {
      mountRendition(
        epubBookRef.current,
        currentCfiRef.current || undefined,
        next
      );
    } else if (renditionRef.current) {
      applyThemeToRendition(renditionRef.current, next);
    }

    // Persist reader settings to SQLite so other devices inherit preferences too
    fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reader: next }),
    }).catch(() => {});
  }

  // Resize epub.js rendition after React commits updated horizontal margin padding
  useEffect(() => {
    const rendition = renditionRef.current as unknown as {
      resize?: (w?: number, h?: number, cfi?: string) => void;
    } | null;
    const viewer = viewerRef.current;
    if (!rendition?.resize || !viewer) return;

    const timer = setTimeout(() => {
      const w = viewer.clientWidth;
      const h = viewer.clientHeight;
      if (w > 0 && h > 0) {
        rendition.resize?.(w, h, currentCfiRef.current || undefined);
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [settings.marginHorizontal]);

  // Bookmarks
  const existingBookmark = bookmarks.find((b) => b.cfi === currentCfi);

  async function handleToggleBookmark() {
    if (!currentCfi) return;
    if (existingBookmark) {
      await handleDeleteBookmark(existingBookmark.id);
      return;
    }
    const res = await fetch(`/api/books/${bookId}/bookmarks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cfi: currentCfi,
        label: chapterTitle || `位置 ${Math.round(percentage)}%`,
        percentage,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setBookmarks((prev) => [data.bookmark, ...prev]);
    }
  }

  async function handleDeleteBookmark(id: string) {
    const res = await fetch(
      `/api/books/${bookId}/bookmarks?bookmarkId=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
    }
  }

  // Highlights
  async function handleCreateHighlight(color: HighlightColor) {
    if (!selection) return;
    const { cfiRange, text } = selection;
    setSelection(null);

    const res = await fetch(`/api/books/${bookId}/highlights`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cfi_range: cfiRange,
        text,
        color,
        chapter_title: chapterTitle,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const created: Highlight = data.highlight;
      setHighlights((prev) => {
        const exists = prev.some(
          (h) => h.id === created.id || h.cfi_range === created.cfi_range
        );
        if (exists) {
          return prev.map((h) =>
            h.id === created.id || h.cfi_range === created.cfi_range
              ? created
              : h
          );
        }
        return [created, ...prev];
      });
      if (renditionRef.current) {
        if (appliedHighlightCfisRef.current.has(created.cfi_range)) {
          try {
            renditionRef.current.annotations.remove(
              created.cfi_range,
              "highlight"
            );
          } catch {
            // ignore
          }
          appliedHighlightCfisRef.current.delete(created.cfi_range);
        }
        syncHighlightsToRendition(renditionRef.current, [created]);
      }
    }
  }

  async function handleDeleteHighlight(id: string) {
    const target = highlights.find((h) => h.id === id);
    const res = await fetch(
      `/api/books/${bookId}/highlights?highlightId=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setHighlights((prev) => prev.filter((h) => h.id !== id));
      if (target && renditionRef.current) {
        try {
          renditionRef.current.annotations.remove(target.cfi_range, "highlight");
          appliedHighlightCfisRef.current.delete(target.cfi_range);
        } catch {
          // ignore
        }
      }
    }
  }

  async function handleUpdateHighlightNote(id: string, note: string) {
    const res = await fetch(`/api/books/${bookId}/highlights`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, note }),
    });
    if (res.ok) {
      const data = await res.json();
      setHighlights((prev) =>
        prev.map((h) => (h.id === id ? data.highlight : h))
      );
    }
  }

  function handleNavigate(target: string) {
    renditionRef.current?.display(target);
  }

  function handleSliderChange(nextPct: number) {
    setPercentage(nextPct);
    const book = epubBookRef.current;
    if (!book) return;
    if (locationsReady && book.locations.length() > 0) {
      const cfi = book.locations.cfiFromPercentage(nextPct / 100);
      if (cfi) renditionRef.current?.display(cfi);
    } else {
      const spineItems = (book.spine as unknown as { items?: Array<{ href: string }> })?.items;
      if (spineItems?.length) {
        const idx = Math.min(
          spineItems.length - 1,
          Math.floor((nextPct / 100) * spineItems.length)
        );
        renditionRef.current?.display(spineItems[idx].href);
      }
    }
  }

  function triggerSelectionAi(mode: PendingAiAction["mode"]) {
    if (!selection) return;
    setPendingAiAction({
      mode,
      selectedText: selection.text,
      ts: Date.now(),
    });
    setSelection(null);
    setAiOpen(true);
  }

  // Extract visible text & page ratio on the currently rendered screen for TTS alignment
  const getVisiblePageAnchor = useCallback((): {
    visibleText: string;
    pageRatio: number;
  } => {
    const rendition = renditionRef.current as unknown as {
      location?: {
        start?: { cfi?: string; displayed?: { page?: number; total?: number } };
        end?: { cfi?: string };
      };
      getRange?: (cfi: string) => Range | undefined;
    } | null;

    const loc = rendition?.location;
    const page = loc?.start?.displayed?.page ?? 1;
    const total = loc?.start?.displayed?.total ?? 1;
    const pageRatio =
      total > 1 ? Math.max(0, Math.min(1, (page - 1) / total)) : 0;

    let visibleText = "";
    try {
      if (loc?.start?.cfi && rendition?.getRange) {
        const startRange = rendition.getRange(loc.start.cfi);
        const endRange = loc.end?.cfi
          ? rendition.getRange(loc.end.cfi)
          : undefined;
        if (startRange) {
          const doc = startRange.startContainer.ownerDocument;
          if (doc) {
            if (
              endRange &&
              endRange.endContainer.ownerDocument === doc
            ) {
              const range = doc.createRange();
              range.setStart(startRange.startContainer, startRange.startOffset);
              range.setEnd(endRange.endContainer, endRange.endOffset);
              visibleText = range.toString().trim();
            } else {
              // Fallback: collect text from startRange forward
              const walker = doc.createTreeWalker(
                doc.body,
                NodeFilter.SHOW_TEXT
              );
              let started = false;
              let collected = "";
              let node: Node | null;
              while ((node = walker.nextNode()) && collected.length < 300) {
                if (node === startRange.startContainer) {
                  started = true;
                  collected += (node.textContent || "").slice(
                    startRange.startOffset
                  );
                } else if (started) {
                  collected += node.textContent || "";
                }
              }
              visibleText = collected.trim();
            }
          }
        }
      }
    } catch {
      // ignore range extraction errors and rely on pageRatio fallback
    }

    return { visibleText, pageRatio };
  }, []);

  // Turn the reader page to keep up with the sentence currently being spoken by TTS
  const syncPageToSentence = useCallback(
    (sentence: string, chunkIndex: number, totalChunks: number) => {
      const rendition = renditionRef.current as unknown as {
        location?: { start?: { cfi?: string }; end?: { cfi?: string } };
        epubcfi?: { compare: (a: string, b: string) => number };
        getContents?: () => Array<{
          document?: Document;
          cfiFromRange?: (range: Range) => string;
        }>;
        display?: (target: string) => Promise<void>;
      } | null;

      if (!rendition?.getContents || !rendition.display) return;
      const content = rendition.getContents()[0];
      const doc = content?.document;
      if (!doc?.body || !content.cfiFromRange) return;

      const normSentence = sentence.replace(/\s+/g, "");
      if (normSentence.length < 4) return;

      // Build normalized text map across text nodes in current chapter
      const nodes: Array<{ node: Text; start: number; offsets: number[] }> = [];
      let fullNorm = "";
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      let cur: Node | null;
      while ((cur = walker.nextNode())) {
        const raw = cur.textContent || "";
        if (!raw) continue;
        const offsets: number[] = [];
        const start = fullNorm.length;
        for (let i = 0; i < raw.length; i++) {
          if (!/\s/.test(raw[i])) {
            fullNorm += raw[i];
            offsets.push(i);
          }
        }
        if (offsets.length > 0) {
          nodes.push({ node: cur as Text, start, offsets });
        }
      }
      if (!fullNorm) return;

      // Find all occurrences of probe and choose the one closest to expected chapter ratio
      const probe = normSentence.slice(0, Math.min(24, normSentence.length));
      const fallbackProbe = normSentence.slice(
        0,
        Math.min(12, normSentence.length)
      );
      const expectedPos =
        totalChunks > 0 ? (chunkIndex / totalChunks) * fullNorm.length : 0;

      const findClosest = (needle: string): number => {
        if (!needle) return -1;
        let bestIdx = -1;
        let bestDist = Infinity;
        let searchFrom = 0;
        while (searchFrom < fullNorm.length) {
          const idx = fullNorm.indexOf(needle, searchFrom);
          if (idx === -1) break;
          const dist = Math.abs(idx - expectedPos);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = idx;
          }
          searchFrom = idx + Math.max(1, Math.floor(needle.length / 2));
        }
        return bestIdx;
      };

      let matchIdx = findClosest(probe);
      if (matchIdx === -1 && fallbackProbe !== probe) {
        matchIdx = findClosest(fallbackProbe);
      }
      if (matchIdx === -1) return;

      // Map normalized offset back to DOM (TextNode, offset)
      const entry = nodes.find(
        (n) => matchIdx >= n.start && matchIdx < n.start + n.offsets.length
      );
      if (!entry) return;

      try {
        const range = doc.createRange();
        const localOffset = entry.offsets[matchIdx - entry.start];
        range.setStart(entry.node, localOffset);
        range.setEnd(
          entry.node,
          Math.min(entry.node.length, localOffset + 1)
        );
        const sentenceCfi = content.cfiFromRange(range);
        if (!sentenceCfi) return;

        // Only turn the page if sentenceCfi is outside the currently displayed page range
        const loc = rendition.location;
        if (
          loc?.start?.cfi &&
          loc?.end?.cfi &&
          rendition.epubcfi?.compare
        ) {
          const cmpStart = rendition.epubcfi.compare(sentenceCfi, loc.start.cfi);
          const cmpEnd = rendition.epubcfi.compare(sentenceCfi, loc.end.cfi);
          if (cmpStart >= 0 && cmpEnd <= 0) {
            return; // Already visible on screen
          }
        }

        ttsDrivingUntilRef.current = Date.now() + 1400;
        rendition.display(sentenceCfi).catch(() => {});
      } catch {
        // ignore CFI comparison/display errors
      }
    },
    []
  );

  if (authLocked) {
    return (
      <AuthGate
        onUnlocked={() => {
          window.location.reload();
        }}
      />
    );
  }

  const themeStyle = THEME_STYLES[settings.theme];

  return (
    <div
      className="fixed inset-0 flex flex-col overflow-hidden transition-colors duration-200"
      style={{ backgroundColor: themeStyle.bg, color: themeStyle.fg }}
    >
      {/* Top Toolbar */}
      <header
        style={{
          backgroundColor: themeStyle.chromeBg,
          borderColor: themeStyle.border,
        }}
        className={`fixed top-0 inset-x-0 z-30 border-b backdrop-blur-md transition-transform duration-200 safe-top ${
          barsVisible ? "translate-y-0" : "-translate-y-full"
        }`}
      >
        <div className="h-14 px-2 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Link
              href="/"
              className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
              title="返回书架"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="text-sm font-medium truncate">
                {bookMeta?.title || "加载中…"}
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] opacity-65 truncate">
                <span className="truncate">{chapterTitle || "正文"}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-0.5 shrink-0">
                  {syncState === "synced" && (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      已同步
                    </>
                  )}
                  {syncState === "syncing" && (
                    <>
                      <Cloud className="w-3 h-3 animate-pulse text-amber-600" />
                      同步中
                    </>
                  )}
                  {syncState === "offline" && (
                    <>
                      <CloudOff className="w-3 h-3 text-amber-600" />
                      离线
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <button
              onClick={() => {
                setNavTab("toc");
                setNavOpen(true);
              }}
              className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="目录与笔记"
            >
              <List className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <button
              onClick={() => {
                setNavTab("search");
                setNavOpen(true);
              }}
              className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="全书搜索"
            >
              <Search className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <button
              onClick={handleToggleBookmark}
              className={`p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer ${
                existingBookmark ? "text-amber-600" : ""
              }`}
              title={existingBookmark ? "取消书签" : "添加书签"}
            >
              {existingBookmark ? (
                <BookmarkCheck className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <BookmarkIcon className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </button>
            <button
              onClick={() => setTtsOpen((v) => !v)}
              className={`p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer ${
                ttsOpen ? "text-amber-600 bg-amber-600/12" : ""
              }`}
              title="听书 (TTS 朗读)"
            >
              <Headphones className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <button
              onClick={() => setAppearanceOpen((v) => !v)}
              className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="排版与主题"
            >
              <Type className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <button
              onClick={() => setAiOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 ml-0.5 rounded-xl bg-amber-600/15 text-amber-700 dark:text-amber-400 hover:bg-amber-600/25 text-xs font-medium transition-colors cursor-pointer"
              title="AI 伴读助手"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">AI 伴读</span>
            </button>
          </div>
        </div>
      </header>

      {/* Sync Toast Notice */}
      {syncNotice && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-stone-900/90 text-white text-xs shadow-lg">
          {syncNotice}
        </div>
      )}

      {/* Main Reader Viewport */}
      <div
        className="relative flex-1 w-full h-full pt-14 pb-12"
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest("button, a, input, textarea")) return;
          if (settingsRef.current.flow !== "paginated") {
            setBarsVisible((v) => !v);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0) return;
          const ratio = (e.clientX - rect.left) / rect.width;
          if (ratio < 0.3) renditionRef.current?.prev();
          else if (ratio > 0.7) renditionRef.current?.next();
          else setBarsVisible((v) => !v);
        }}
      >
        {loading && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 opacity-70">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="text-sm">正在打开电子书…</span>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center">
            <p className="text-sm text-red-500 mb-4">{error}</p>
            <Link
              href="/"
              className="px-4 py-2 rounded-xl bg-amber-700 text-white text-sm"
            >
              返回书架
            </Link>
          </div>
        )}

        {/* Desktop Left/Right Page Turn Buttons */}
        {settings.flow === "paginated" && !loading && !error && (
          <>
            <button
              onClick={() => renditionRef.current?.prev()}
              className="hidden sm:flex fixed left-1 top-1/2 -translate-y-1/2 z-20 w-9 h-24 items-center justify-center rounded-xl opacity-25 hover:opacity-85 hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer"
              aria-label="上一页"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              onClick={() => renditionRef.current?.next()}
              className="hidden sm:flex fixed right-1 top-1/2 -translate-y-1/2 z-20 w-9 h-24 items-center justify-center rounded-xl opacity-25 hover:opacity-85 hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer"
              aria-label="下一页"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </>
        )}

        <div
          className="w-full h-full max-w-5xl mx-auto"
          style={{
            paddingLeft: `min(${settings.marginHorizontal}px, 22vw)`,
            paddingRight: `min(${settings.marginHorizontal}px, 22vw)`,
          }}
        >
          <div ref={viewerRef} className="w-full h-full" />
        </div>
      </div>

      {/* Text Selection Floating Action Bar */}
      {selection && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 z-40 w-[94vw] max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-ink)] shadow-2xl p-3 space-y-2.5 ${
            ttsOpen ? "bottom-44" : "bottom-16"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs text-[var(--text-muted)] line-clamp-2">
              「{selection.text}」
            </p>
            <button
              onClick={() => setSelection(null)}
              className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-ink)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            {/* Highlight colors */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-[var(--text-muted)] mr-0.5">
                划线:
              </span>
              {(
                [
                  { id: "yellow", cls: "bg-amber-300" },
                  { id: "green", cls: "bg-emerald-300" },
                  { id: "blue", cls: "bg-sky-300" },
                  { id: "pink", cls: "bg-rose-300" },
                ] as Array<{ id: HighlightColor; cls: string }>
              ).map((c) => (
                <button
                  key={c.id}
                  onClick={() => handleCreateHighlight(c.id)}
                  className={`w-5 h-5 rounded-full ${c.cls} ring-1 ring-black/15 hover:scale-110 transition-transform cursor-pointer`}
                  title="添加高亮"
                />
              ))}
            </div>

            {/* AI quick actions */}
            <div className="flex items-center gap-1">
              <button
                onClick={() => triggerSelectionAi("explain")}
                className="px-2 py-1 rounded-lg bg-amber-600/12 text-amber-700 dark:text-amber-400 text-xs font-medium hover:bg-amber-600/20 cursor-pointer"
              >
                解释
              </button>
              <button
                onClick={() => triggerSelectionAi("translate")}
                className="px-2 py-1 rounded-lg bg-amber-600/12 text-amber-700 dark:text-amber-400 text-xs font-medium hover:bg-amber-600/20 cursor-pointer"
              >
                翻译
              </button>
              <button
                onClick={() => triggerSelectionAi("simplify")}
                className="px-2 py-1 rounded-lg bg-amber-600/12 text-amber-700 dark:text-amber-400 text-xs font-medium hover:bg-amber-600/20 cursor-pointer"
              >
                提炼
              </button>
              <button
                onClick={() => triggerSelectionAi("chat")}
                className="px-2 py-1 rounded-lg bg-amber-700 text-white text-xs font-medium hover:bg-amber-800 cursor-pointer"
              >
                问 AI
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Progress Bar */}
      <footer
        style={{
          backgroundColor: themeStyle.chromeBg,
          borderColor: themeStyle.border,
        }}
        className={`fixed bottom-0 inset-x-0 z-30 border-t backdrop-blur-md transition-transform duration-200 safe-bottom ${
          barsVisible ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="max-w-4xl mx-auto px-4 h-12 flex items-center gap-3">
          <button
            onClick={() => renditionRef.current?.prev()}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            title="上一页"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={percentage}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            className="flex-1 accent-amber-600 h-1.5"
            aria-label="阅读进度"
          />

          <span className="text-xs font-medium tabular-nums w-12 text-right opacity-80">
            {percentage.toFixed(1)}%
          </span>

          <button
            onClick={() => renditionRef.current?.next()}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            title="下一页"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </footer>

      <TtsPlayerBar
        open={ttsOpen}
        onClose={() => setTtsOpen(false)}
        bookId={bookId}
        bookTitle={bookMeta?.title || ""}
        bookAuthor={bookMeta?.author || ""}
        hasCover={Boolean(bookMeta?.cover_path)}
        spineIndex={spineIndex}
        settingsVersion={settingsVersion}
        pageSyncVersion={pageSyncVersion}
        getVisiblePageAnchor={getVisiblePageAnchor}
        onSentenceChange={syncPageToSentence}
        onAdvanceChapter={(href, nextIdx) => {
          ttsDrivingUntilRef.current = Date.now() + 1800;
          setSpineIndex(nextIdx);
          renditionRef.current?.display(href);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Drawers & Popovers */}
      <NavigationDrawer
        open={navOpen}
        activeTab={navTab}
        onTabChange={setNavTab}
        onClose={() => setNavOpen(false)}
        bookId={bookId}
        toc={toc}
        currentHref={currentHref}
        bookmarks={bookmarks}
        highlights={highlights}
        onNavigate={handleNavigate}
        onDeleteBookmark={handleDeleteBookmark}
        onDeleteHighlight={handleDeleteHighlight}
        onUpdateHighlightNote={handleUpdateHighlightNote}
      />

      <AppearancePanel
        open={appearanceOpen}
        settings={settings}
        onChange={handleUpdateSettings}
        onClose={() => setAppearanceOpen(false)}
      />

      <AiDrawer
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        bookId={bookId}
        bookTitle={bookMeta?.title || ""}
        chapterTitle={chapterTitle}
        spineIndex={spineIndex}
        pendingAction={pendingAiAction}
        onPendingActionConsumed={() => setPendingAiAction(null)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsVersion((v) => v + 1);
        }}
      />
    </div>
  );
}

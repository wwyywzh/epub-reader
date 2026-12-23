"use client";

import {
  BookOpen,
  Columns2,
  ScrollText,
  Square,
  X,
} from "lucide-react";
import {
  ReaderFlow,
  ReaderFont,
  ReaderSettings,
  ReaderTheme,
} from "@/lib/types";

interface AppearancePanelProps {
  open: boolean;
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
}

const THEMES: Array<{ id: ReaderTheme; label: string; bg: string; fg: string }> =
  [
    { id: "light", label: "日间", bg: "#ffffff", fg: "#1c1917" },
    { id: "sepia", label: "护眼", bg: "#f4ecd8", fg: "#433422" },
    { id: "dark", label: "夜间", bg: "#18181b", fg: "#e4e4e7" },
  ];

const FONTS: Array<{ id: ReaderFont; label: string }> = [
  { id: "serif", label: "宋体 / 衬线" },
  { id: "sans", label: "黑体 / 无衬线" },
  { id: "system", label: "系统默认" },
];

export function AppearancePanel({
  open,
  settings,
  onChange,
  onClose,
}: AppearancePanelProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-start sm:justify-end bg-black/25 sm:bg-transparent">
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative z-10 w-full sm:w-80 sm:mt-16 sm:mr-4 rounded-t-2xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-ink)] shadow-xl p-5 space-y-5 safe-bottom">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">排版与外观</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Theme */}
        <div>
          <div className="text-xs text-[var(--text-muted)] mb-2">阅读主题</div>
          <div className="grid grid-cols-3 gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => onChange({ theme: t.id })}
                style={{ backgroundColor: t.bg, color: t.fg }}
                className={`py-2 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                  settings.theme === t.id
                    ? "ring-2 ring-amber-600 border-amber-600"
                    : "border-black/15"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Reading Flow */}
        <div>
          <div className="text-xs text-[var(--text-muted)] mb-2">阅读模式</div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "paginated", label: "左右翻页", icon: BookOpen },
                { id: "scrolled", label: "上下滚动", icon: ScrollText },
              ] as Array<{ id: ReaderFlow; label: string; icon: typeof BookOpen }>
            ).map((item) => {
              const Icon = item.icon;
              const active = settings.flow === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onChange({ flow: item.id })}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? "bg-amber-600/15 border-amber-600 text-amber-700 dark:text-amber-400"
                      : "border-[var(--border-subtle)] hover:bg-black/5 dark:hover:bg-white/5"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop spread mode */}
        {settings.flow === "paginated" && (
          <div className="hidden sm:block">
            <div className="text-xs text-[var(--text-muted)] mb-2">
              宽屏栏数（电脑端）
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => onChange({ spread: "none" })}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
                  settings.spread === "none"
                    ? "bg-amber-600/15 border-amber-600 text-amber-700 dark:text-amber-400"
                    : "border-[var(--border-subtle)]"
                }`}
              >
                <Square className="w-3.5 h-3.5" />
                单栏居中
              </button>
              <button
                onClick={() => onChange({ spread: "auto" })}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
                  settings.spread === "auto"
                    ? "bg-amber-600/15 border-amber-600 text-amber-700 dark:text-amber-400"
                    : "border-[var(--border-subtle)]"
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                双栏对开
              </button>
            </div>
          </div>
        )}

        {/* Font family */}
        <div>
          <div className="text-xs text-[var(--text-muted)] mb-2">字体</div>
          <div className="grid grid-cols-3 gap-1.5">
            {FONTS.map((f) => (
              <button
                key={f.id}
                onClick={() => onChange({ fontFamily: f.id })}
                className={`py-1.5 px-2 rounded-xl text-xs border transition-colors cursor-pointer ${
                  settings.fontFamily === f.id
                    ? "bg-amber-600/15 border-amber-600 text-amber-700 dark:text-amber-400 font-medium"
                    : "border-[var(--border-subtle)]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Font Size */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-[var(--text-muted)]">字号</span>
            <span className="font-medium tabular-nums">{settings.fontSize}px</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() =>
                onChange({ fontSize: Math.max(14, settings.fontSize - 1) })
              }
              className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] text-sm font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            >
              A-
            </button>
            <input
              type="range"
              min={14}
              max={28}
              step={1}
              value={settings.fontSize}
              onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
              className="flex-1 accent-amber-600"
            />
            <button
              onClick={() =>
                onChange({ fontSize: Math.min(28, settings.fontSize + 1) })
              }
              className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] text-sm font-medium cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            >
              A+
            </button>
          </div>
        </div>

        {/* Line Height */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-[var(--text-muted)]">行距</span>
            <span className="font-medium tabular-nums">
              {settings.lineHeight.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={1.4}
            max={2.2}
            step={0.05}
            value={settings.lineHeight}
            onChange={(e) => onChange({ lineHeight: Number(e.target.value) })}
            className="w-full accent-amber-600"
          />
        </div>

        {/* Horizontal Margin */}
        <div className="hidden sm:block">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-[var(--text-muted)]">页边距</span>
            <span className="font-medium tabular-nums">
              {settings.marginHorizontal}px
            </span>
          </div>
          <input
            type="range"
            min={16}
            max={80}
            step={4}
            value={settings.marginHorizontal}
            onChange={(e) =>
              onChange({ marginHorizontal: Number(e.target.value) })
            }
            className="w-full accent-amber-600"
          />
        </div>
      </div>
    </div>
  );
}

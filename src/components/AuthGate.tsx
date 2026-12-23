"use client";

import { useState } from "react";
import { BookOpen, Lock } from "lucide-react";

interface AuthGateProps {
  onUnlocked: () => void;
}

export function AuthGate({ onUnlocked }: AuthGateProps) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "密码错误");
        return;
      }
      onUnlocked();
    } catch {
      setError("无法连接到本地服务器");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-paper)]">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 shadow-sm">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-amber-600/10 text-amber-700 dark:text-amber-400 flex items-center justify-center mb-3">
            <BookOpen className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">墨笺阅读</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            此书库已开启访问密码保护
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="relative">
            <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="输入访问密码"
              autoFocus
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/40"
            />
          </div>

          {error && <p className="text-xs text-red-500 text-center">{error}</p>}

          <button
            type="submit"
            disabled={loading || !password}
            className="w-full py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {loading ? "验证中…" : "解锁书库"}
          </button>
        </form>
      </div>
    </div>
  );
}

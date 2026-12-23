import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-guard";
import { getAiSettings } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const saved = getAiSettings();
  const baseUrl = (body.baseUrl || saved.baseUrl || "").replace(/\/+$/, "");
  const apiKey = body.apiKey || saved.apiKey || "";
  const model = body.model || saved.model || "";

  if (!baseUrl || !model) {
    return NextResponse.json(
      { ok: false, error: "请先填写 Base URL 和模型名称" },
      { status: 400 }
    );
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with OK" }],
        max_tokens: 16,
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return NextResponse.json(
        {
          ok: false,
          error: `接口返回 ${res.status}: ${errText.slice(0, 200)}`,
        },
        { status: 400 }
      );
    }

    const data = await res.json();
    const reply = data?.choices?.[0]?.message?.content ?? "OK";
    return NextResponse.json({ ok: true, reply });
  } catch (err) {
    const message = err instanceof Error ? err.message : "连接失败";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

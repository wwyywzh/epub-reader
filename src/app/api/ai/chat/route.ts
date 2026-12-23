import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { requireAuth } from "@/lib/api-guard";
import {
  BOOKS_DIR,
  getAiSettings,
  getBookById,
  getCachedAiSummary,
  insertAiMessage,
  listAiMessages,
  saveCachedAiSummary,
} from "@/lib/db";
import { extractEpubChapters } from "@/lib/epub-parser";

export const runtime = "nodejs";

type AiMode =
  | "chat"
  | "explain"
  | "translate"
  | "simplify"
  | "chapter_summary"
  | "recap";

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n...(已截断)`;
}

export async function POST(req: NextRequest) {
  const denied = await requireAuth(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  if (!body || typeof body.bookId !== "string") {
    return NextResponse.json({ error: "缺少 bookId" }, { status: 400 });
  }

  const book = getBookById(body.bookId);
  if (!book) {
    return NextResponse.json({ error: "书籍不存在" }, { status: 404 });
  }

  const ai = getAiSettings();
  const baseUrl = ai.baseUrl.replace(/\/+$/, "");
  if (!baseUrl || !ai.model) {
    return NextResponse.json(
      { error: "请先在「设置」中配置 AI 接口地址与模型名称" },
      { status: 400 }
    );
  }

  const mode: AiMode = body.mode || "chat";
  const selectedText: string =
    typeof body.selectedText === "string" ? body.selectedText.trim() : "";
  const userQuestion: string =
    typeof body.question === "string" ? body.question.trim() : "";
  const chapterTitle: string =
    typeof body.chapterTitle === "string" ? body.chapterTitle.trim() : "";
  const spineIndex: number =
    typeof body.spineIndex === "number" && Number.isFinite(body.spineIndex)
      ? Math.max(0, Math.floor(body.spineIndex))
      : 0;
  const forceRefresh = Boolean(body.forceRefresh);

  if (
    (mode === "explain" || mode === "translate" || mode === "simplify") &&
    !selectedText
  ) {
    return NextResponse.json({ error: "请先选中需要处理的文本" }, { status: 400 });
  }

  // Check summary cache for chapter_summary
  const summaryCacheKey =
    mode === "chapter_summary" ? `${book.id}:ch:${spineIndex}` : null;
  if (summaryCacheKey && !forceRefresh) {
    const cached = getCachedAiSummary(summaryCacheKey);
    if (cached) {
      const displayLabel = `总结本章${chapterTitle ? `：${chapterTitle}` : ""}`;
      insertAiMessage({
        book_id: book.id,
        role: "user",
        content: displayLabel,
        chapter_title: chapterTitle || null,
      });
      insertAiMessage({
        book_id: book.id,
        role: "assistant",
        content: cached,
        chapter_title: chapterTitle || null,
      });
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ delta: cached, cached: true })}\n\n`
            )
          );
          controller.enqueue(encoder.encode(`data: [DONE]\n\n`));
          controller.close();
        },
      });
      return new NextResponse(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
        },
      });
    }
  }

  // Extract chapter context from EPUB when needed
  let chapterContext = "";
  let recapContext = "";
  const epubPath = path.join(BOOKS_DIR, path.basename(book.file_path));

  if (
    fs.existsSync(epubPath) &&
    (mode === "chapter_summary" || mode === "recap" || mode === "chat")
  ) {
    try {
      const chapters = await extractEpubChapters(epubPath);
      const currentChapter =
        chapters.find((c) => c.index === spineIndex) || chapters[spineIndex];

      if (mode === "recap") {
        // Spoiler-free: ONLY include chapters strictly before or up to current spineIndex
        const readChapters = chapters.filter(
          (c) => c.index <= spineIndex && c.text.length > 60
        );
        const recentRead = readChapters.slice(-8);
        const perChapterBudget = Math.max(
          800,
          Math.floor(14000 / Math.max(1, recentRead.length))
        );
        recapContext = recentRead
          .map(
            (c) =>
              `### ${c.title}\n${truncateText(c.text, perChapterBudget)}`
          )
          .join("\n\n");
      } else if (currentChapter) {
        chapterContext = truncateText(currentChapter.text, 12000);
      }
    } catch (err) {
      console.warn("Could not extract chapter text for AI:", err);
    }
  }

  // Build prompt based on mode
  let userDisplayPrompt = userQuestion;
  let promptForModel = userQuestion;

  if (mode === "explain") {
    userDisplayPrompt = `解释选段：「${truncateText(selectedText, 80)}」`;
    promptForModel = `我正在阅读《${book.title}》（作者：${book.author}）${
      chapterTitle ? `的「${chapterTitle}」` : ""
    }。请结合上下文，清晰解释下面这段文字中的概念、背景、隐喻或人物关系：\n\n「${selectedText}」`;
  } else if (mode === "translate") {
    userDisplayPrompt = `翻译选段：「${truncateText(selectedText, 80)}」`;
    promptForModel = `请将《${book.title}》中的下面这段文字准确、自然地翻译为中文（如果原文已是中文，则翻译为地道英文），保留原作语气：\n\n「${selectedText}」`;
  } else if (mode === "simplify") {
    userDisplayPrompt = `提炼选段：「${truncateText(selectedText, 80)}」`;
    promptForModel = `请用通俗易懂的要点提炼《${book.title}》中下面这段话的核心意思：\n\n「${selectedText}」`;
  } else if (mode === "chapter_summary") {
    userDisplayPrompt = `总结本章${chapterTitle ? `：${chapterTitle}` : ""}`;
    promptForModel = `请总结《${book.title}》（作者：${book.author}）当前章节「${
      chapterTitle || `第 ${spineIndex + 1} 节`
    }」的内容，输出：\n1. 核心梗概/主旨（2-3句话）\n2. 关键要点或事件（3-5条）\n3. 重要人物/概念（如有）\n\n章节正文如下：\n${
      chapterContext || "（未能提取到正文，请根据章节标题作简要提示）"
    }`;
  } else if (mode === "recap") {
    userDisplayPrompt = `前情提要（截至「${chapterTitle || `第 ${spineIndex + 1} 节`}」，防剧透）`;
    promptForModel = `我正在重拾阅读《${book.title}》（作者：${book.author}），目前刚读到「${
      chapterTitle || `第 ${spineIndex + 1} 节`
    }」。请**严格仅基于以下已读内容**生成一份“前情提要”，帮我快速回忆起前面的主线、关键人物与悬念，**严禁剧透后续未读情节**：\n\n${
      recapContext || "（当前在书籍开头，暂无足够前文内容）"
    }`;
  } else {
    // chat mode
    if (!userQuestion) {
      return NextResponse.json({ error: "请输入问题" }, { status: 400 });
    }
    const parts: string[] = [
      `书籍：《${book.title}》（作者：${book.author}）`,
    ];
    if (chapterTitle) parts.push(`当前章节：${chapterTitle}`);
    if (selectedText) parts.push(`读者引用选段：\n「${selectedText}」`);
    if (chapterContext) {
      parts.push(`当前章节参考正文（节选）：\n${truncateText(chapterContext, 6000)}`);
    }
    parts.push(`读者提问：${userQuestion}`);
    promptForModel = parts.join("\n\n");
  }

  // Read prior chat history BEFORE inserting the current user message
  const prior = mode === "chat" ? listAiMessages(book.id, 8) : [];

  // Build OpenAI messages array
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    {
      role: "system",
      content: ai.systemPrompt,
    },
  ];
  for (const msg of prior) {
    messages.push({ role: msg.role, content: msg.content });
  }
  messages.push({ role: "user", content: promptForModel });

  // Call OpenAI-compatible API with streaming
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (ai.apiKey) {
    headers.Authorization = `Bearer ${ai.apiKey}`;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: ai.model,
        messages,
        stream: true,
        temperature: 0.7,
      }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "无法连接到 AI 服务";
    return NextResponse.json({ error: `连接 AI 接口失败: ${message}` }, { status: 502 });
  }

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => "");
    return NextResponse.json(
      {
        error: `AI 接口错误 (${upstream.status}): ${errText.slice(0, 300)}`,
      },
      { status: 502 }
    );
  }

  // Persist user message only after upstream stream is established
  insertAiMessage({
    book_id: book.id,
    role: "user",
    content: userDisplayPrompt,
    context_text: selectedText || null,
    chapter_title: chapterTitle || null,
  });

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const upstreamReader = upstream.body.getReader();

  const stream = new ReadableStream({
    async start(controller) {
      let fullReply = "";
      let buffer = "";

      try {
        while (true) {
          const { done, value } = await upstreamReader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith("data:")) continue;
            const payload = trimmed.slice(5).trim();
            if (payload === "[DONE]") continue;

            try {
              const json = JSON.parse(payload);
              const delta = json?.choices?.[0]?.delta?.content;
              if (typeof delta === "string" && delta.length > 0) {
                fullReply += delta;
                controller.enqueue(
                  encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`)
                );
              }
            } catch {
              // ignore non-JSON keepalive lines
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "流式读取中断";
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: msg })}\n\n`)
        );
      } finally {
        if (fullReply.trim()) {
          insertAiMessage({
            book_id: book.id,
            role: "assistant",
            content: fullReply,
            chapter_title: chapterTitle || null,
          });
          if (summaryCacheKey) {
            saveCachedAiSummary(summaryCacheKey, book.id, fullReply);
          }
        }
        controller.enqueue(encoder.encode(`data: [DONE]\n\n`));
        controller.close();
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

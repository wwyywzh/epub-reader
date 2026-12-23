import { NextRequest, NextResponse } from "next/server";
import { isRequestAuthenticated } from "@/lib/auth";
import { listBooks } from "@/lib/db";
import { escapeHtml, renderEinkDocument, renderEinkLoginPage } from "@/lib/eink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authed = await isRequestAuthenticated(req.headers.get("authorization"));
  if (!authed) {
    const nextPath = req.nextUrl.pathname + req.nextUrl.search;
    return new NextResponse(renderEinkLoginPage(nextPath), {
      status: 401,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const allBooks = listBooks();
  const filtered = q
    ? allBooks.filter((b) => {
        const needle = q.toLowerCase();
        return (
          b.title.toLowerCase().includes(needle) ||
          b.author.toLowerCase().includes(needle)
        );
      })
    : allBooks;

  const listHtml =
    filtered.length === 0
      ? `<p style="padding: 24px 0; font-size: 16px;">${
          q
            ? `未找到匹配「${escapeHtml(q)}」的书籍。`
            : "书架暂无书籍。请先在手机或电脑端上传 EPUB 电子书。"
        }</p>`
      : filtered
          .map((book) => {
            const pct = Math.round(book.percentage ?? 0);
            const chapter = book.chapter_title
              ? ` · ${escapeHtml(book.chapter_title)}`
              : "";
            const progressLabel = pct > 0 ? `已读 ${pct}%` : "未开始";
            return `
              <a class="book-row" href="/eink/read/${encodeURIComponent(book.id)}">
                <div class="book-title">${escapeHtml(book.title)}</div>
                <div class="muted">${escapeHtml(book.author)} · ${progressLabel}${chapter}</div>
              </a>
            `;
          })
          .join("");

  const html = renderEinkDocument({
    title: "墨笺阅读 · 墨水屏版",
    bodyHtml: `
      <table class="topbar">
        <tr>
          <td class="brand">墨笺 · 墨水屏版</td>
          <td style="text-align:right;">
            <a class="btn btn-sm" href="/?mode=full">标准版</a>
          </td>
        </tr>
      </table>

      <form method="GET" action="/eink" style="margin-bottom: 12px;">
        <table style="width:100%; border-collapse:collapse;">
          <tr>
            <td>
              <input
                type="text"
                name="q"
                value="${escapeHtml(q)}"
                class="input"
                style="width:100%;"
                placeholder="搜索书名或作者"
              />
            </td>
            <td style="width:76px; padding-left:6px;">
              <button type="submit" class="btn btn-primary" style="width:100%; margin:0;">搜索</button>
            </td>
            ${
              q
                ? `<td style="width:60px; padding-left:6px;"><a class="btn" style="width:100%; margin:0;" href="/eink">清空</a></td>`
                : ""
            }
          </tr>
        </table>
      </form>

      <div class="muted" style="padding-bottom:6px; border-bottom:1px solid #000000;">
        共 ${filtered.length} 本书 · 阅读进度与手机/电脑端实时同步
      </div>

      <div>
        ${listHtml}
      </div>
    `,
  });

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

import { XMLParser } from "fast-xml-parser";
import { Book, OpdsAcquisitionLink, OpdsEntry, OpdsFeed } from "./types";

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  removeNSPrefix: true,
});

function toArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function textOf(val: unknown): string {
  if (typeof val === "string") return val.trim();
  if (typeof val === "number") return String(val);
  if (Array.isArray(val)) return val.map(textOf).filter(Boolean).join(", ");
  if (val && typeof val === "object" && "#text" in val) {
    return textOf((val as Record<string, unknown>)["#text"]);
  }
  return "";
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function resolveOpdsUrl(baseUrl: string, href: string): string {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return href;
  }
}

export function assertHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("仅支持有效的 http:// 或 https:// 地址");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("仅支持有效的 http:// 或 https:// 地址");
  }
  return parsed;
}

export function buildBasicAuthHeaders(
  username?: string,
  password?: string
): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": "InkLeaf-EPUB-Reader/1.0 (OPDS)",
    Accept:
      "application/atom+xml, application/opds+json, application/xml, text/xml, application/json, */*",
  };
  if (username || password) {
    const token = Buffer.from(`${username || ""}:${password || ""}`).toString(
      "base64"
    );
    headers.Authorization = `Basic ${token}`;
  }
  return headers;
}

export function buildScopedOpdsHeaders(
  targetUrl: string,
  source?: { url: string; username?: string; password?: string } | null
): Record<string, string> {
  const target = assertHttpUrl(targetUrl);
  if (source && (source.username || source.password)) {
    try {
      const sourceOrigin = new URL(source.url).origin;
      if (sourceOrigin === target.origin) {
        return buildBasicAuthHeaders(source.username, source.password);
      }
    } catch {
      // Do not attach Basic Auth if source URL cannot be parsed
    }
  }
  return buildBasicAuthHeaders();
}

// ─── OPDS 2.0 (JSON) Parser ─────────────────────────────────────────

function parseOpds2Json(json: Record<string, unknown>, baseUrl: string): OpdsFeed {
  const metadata = (json.metadata as Record<string, unknown>) || {};
  const title = textOf(metadata.title) || "OPDS 书库";
  const links = toArray(json.links as Array<Record<string, unknown>>);

  const findLink = (rel: string): string | null => {
    const found = links.find((l) => {
      const r = l.rel;
      if (Array.isArray(r)) return r.includes(rel);
      return r === rel;
    });
    return typeof found?.href === "string"
      ? resolveOpdsUrl(baseUrl, found.href)
      : null;
  };

  const searchLinkObj = links.find((l) => {
    const r = l.rel;
    return Array.isArray(r) ? r.includes("search") : r === "search";
  });
  const searchUrl =
    typeof searchLinkObj?.href === "string"
      ? resolveOpdsUrl(baseUrl, searchLinkObj.href)
      : null;

  const entries: OpdsEntry[] = [];

  // Navigation items
  const navigation = toArray(json.navigation as Array<Record<string, unknown>>);
  for (let i = 0; i < navigation.length; i++) {
    const item = navigation[i];
    if (typeof item.href !== "string") continue;
    entries.push({
      id: `nav-${i}-${item.href}`,
      title: textOf(item.title) || "分类",
      author: "",
      summary: textOf(item.subtitle),
      coverUrl: null,
      navigationHref: resolveOpdsUrl(baseUrl, item.href),
      epubLinks: [],
    });
  }

  // Publications
  const publications = toArray(
    json.publications as Array<Record<string, unknown>>
  );
  for (let i = 0; i < publications.length; i++) {
    const pub = publications[i];
    const meta = (pub.metadata as Record<string, unknown>) || {};
    const pubLinks = toArray(pub.links as Array<Record<string, unknown>>);
    const images = toArray(pub.images as Array<Record<string, unknown>>);

    const epubLinks: OpdsAcquisitionLink[] = pubLinks
      .filter(
        (l) =>
          typeof l.href === "string" &&
          typeof l.type === "string" &&
          l.type.toLowerCase().includes("epub")
      )
      .map((l) => ({
        href: resolveOpdsUrl(baseUrl, String(l.href)),
        type: String(l.type),
        title: typeof l.title === "string" ? l.title : undefined,
      }));

    const coverHref =
      typeof images[0]?.href === "string"
        ? resolveOpdsUrl(baseUrl, images[0].href)
        : null;

    const authors = toArray(meta.author)
      .map((a) =>
        typeof a === "string"
          ? a
          : textOf((a as Record<string, unknown>)?.name)
      )
      .filter(Boolean)
      .join(", ");

    entries.push({
      id: textOf(meta.identifier) || `pub-${i}`,
      title: textOf(meta.title) || "未命名书籍",
      author: authors || "未知作者",
      summary: stripTags(textOf(meta.description)),
      coverUrl: coverHref,
      navigationHref: null,
      epubLinks,
      updated: textOf(meta.modified),
    });
  }

  // Groups (flatten navigation/publications inside groups)
  const groups = toArray(json.groups as Array<Record<string, unknown>>);
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const g = groups[gIdx];
    const gMeta = (g.metadata as Record<string, unknown>) || {};
    const gLinks = toArray(g.links as Array<Record<string, unknown>>);
    const selfLink = gLinks.find((l) => l.rel === "self" && typeof l.href === "string");
    if (selfLink) {
      entries.push({
        id: `group-${gIdx}`,
        title: textOf(gMeta.title) || "分组",
        author: "",
        summary: "",
        coverUrl: null,
        navigationHref: resolveOpdsUrl(baseUrl, String(selfLink.href)),
        epubLinks: [],
      });
    }
  }

  const hasBooks = entries.some((e) => e.epubLinks.length > 0);

  return {
    title,
    url: baseUrl,
    kind: hasBooks ? "acquisition" : "navigation",
    entries,
    nextUrl: findLink("next"),
    prevUrl: findLink("previous") || findLink("prev"),
    searchUrl,
  };
}

// ─── OPDS 1.2 (Atom XML) Parser ─────────────────────────────────────

function parseOpds1Xml(xmlText: string, baseUrl: string): OpdsFeed {
  const parsed = xmlParser.parse(xmlText);
  const feed = parsed?.feed;
  if (!feed) {
    throw new Error("无法解析 OPDS 内容：缺少 Atom <feed> 根节点");
  }

  const title = textOf(feed.title) || "OPDS 书库";
  const feedLinks = toArray(feed.link) as Array<Record<string, string>>;

  let nextUrl: string | null = null;
  let prevUrl: string | null = null;
  let searchUrl: string | null = null;

  for (const l of feedLinks) {
    const rel = String(l["@_rel"] || "").toLowerCase();
    const href = l["@_href"];
    if (!href) continue;
    const resolved = resolveOpdsUrl(baseUrl, href);
    if (rel === "next") nextUrl = resolved;
    else if (rel === "previous" || rel === "prev") prevUrl = resolved;
    else if (rel === "search") searchUrl = resolved;
  }

  const rawEntries = toArray(feed.entry) as Array<Record<string, unknown>>;
  const entries: OpdsEntry[] = rawEntries.map((entry, idx) => {
    const entryLinks = toArray(entry.link) as Array<Record<string, string>>;

    const epubLinks: OpdsAcquisitionLink[] = [];
    let navigationHref: string | null = null;
    let coverUrl: string | null = null;
    let thumbUrl: string | null = null;

    for (const l of entryLinks) {
      const rel = String(l["@_rel"] || "").toLowerCase();
      const type = String(l["@_type"] || "").toLowerCase();
      const href = l["@_href"];
      if (!href) continue;
      const resolved = resolveOpdsUrl(baseUrl, href);

      // EPUB acquisition link
      if (
        type.includes("application/epub+zip") ||
        type.includes("epub") ||
        (rel.includes("acquisition") && resolved.toLowerCase().endsWith(".epub"))
      ) {
        epubLinks.push({
          href: resolved,
          type: l["@_type"] || "application/epub+zip",
          title: l["@_title"],
        });
      }

      // Cover / thumbnail image
      if (
        rel === "http://opds-spec.org/image/thumbnail" ||
        rel === "x-stanza-cover-image-thumbnail"
      ) {
        thumbUrl = resolved;
      } else if (
        rel === "http://opds-spec.org/image" ||
        rel === "x-stanza-cover-image" ||
        (rel.includes("image") && type.startsWith("image/"))
      ) {
        coverUrl = resolved;
      }

      // Subsection / navigation link
      if (
        !navigationHref &&
        (type.includes("application/atom+xml") ||
          type.includes("profile=opds-catalog") ||
          rel === "subsection" ||
          rel === "http://opds-spec.org/subsection" ||
          rel === "http://opds-spec.org/sort/popular" ||
          rel === "http://opds-spec.org/sort/new")
      ) {
        navigationHref = resolved;
      }
    }

    const authors = toArray(entry.author)
      .map((a) => textOf((a as Record<string, unknown>)?.name || a))
      .filter(Boolean)
      .join(", ");

    const summary = stripTags(textOf(entry.summary) || textOf(entry.content));

    return {
      id: textOf(entry.id) || `entry-${idx}`,
      title: textOf(entry.title) || "未命名",
      author: authors,
      summary,
      coverUrl: thumbUrl || coverUrl,
      navigationHref: epubLinks.length > 0 ? null : navigationHref,
      epubLinks,
      updated: textOf(entry.updated),
    };
  });

  const hasBooks = entries.some((e) => e.epubLinks.length > 0);

  return {
    title,
    url: baseUrl,
    kind: hasBooks ? "acquisition" : "navigation",
    entries,
    nextUrl,
    prevUrl,
    searchUrl,
  };
}

export async function fetchAndParseOpdsFeed(
  url: string,
  source?: { url: string; username?: string; password?: string } | null
): Promise<OpdsFeed> {
  assertHttpUrl(url);
  const headers = buildScopedOpdsHeaders(url, source);
  const res = await fetch(url, {
    headers,
    redirect: "follow",
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    throw new Error(`OPDS 服务器返回 ${res.status} ${res.statusText}`);
  }

  const finalUrl = res.url || url;
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const text = await res.text();

  if (
    contentType.includes("json") ||
    text.trimStart().startsWith("{")
  ) {
    const json = JSON.parse(text);
    return parseOpds2Json(json, finalUrl);
  }

  return parseOpds1Xml(text, finalUrl);
}

/**
 * Resolves an OPDS search link (either direct URI template with {searchTerms}
 * or an OpenSearchDescription XML document) into a concrete search URL.
 */
export async function resolveOpdsSearchUrl(
  searchHref: string,
  query: string,
  source?: { url: string; username?: string; password?: string } | null
): Promise<string> {
  assertHttpUrl(searchHref);
  const encoded = encodeURIComponent(query.trim());

  if (searchHref.includes("{searchTerms}")) {
    const concrete = searchHref.replace(/\{searchTerms\??\}/g, encoded);
    assertHttpUrl(concrete);
    return concrete;
  }

  // Fetch OpenSearchDescription XML
  const headers = buildScopedOpdsHeaders(searchHref, source);
  const res = await fetch(searchHref, {
    headers,
    redirect: "follow",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`无法获取 OPDS 搜索描述 (${res.status})`);
  }

  const xml = await res.text();
  const parsed = xmlParser.parse(xml);
  const urls = toArray(
    parsed?.OpenSearchDescription?.Url
  ) as Array<Record<string, string>>;

  const preferred =
    urls.find((u) => String(u["@_type"] || "").includes("atom+xml")) || urls[0];
  const template = preferred?.["@_template"];
  if (!template) {
    throw new Error("此 OPDS 书源未提供有效的搜索模板");
  }

  const resolved = resolveOpdsUrl(res.url || searchHref, template);
  const concrete = resolved.replace(/\{searchTerms\??\}/g, encoded);
  assertHttpUrl(concrete);
  return concrete;
}

// ─── Local Library OPDS 1.2 Atom XML Generator ──────────────────────

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function isoDate(ts?: number | null): string {
  return new Date(ts || Date.now()).toISOString();
}

export function generateOpdsRootFeed(origin: string): string {
  const now = isoDate();
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog">
  <id>urn:inkleaf:opds:root</id>
  <title>墨笺阅读 · 本地书库</title>
  <updated>${now}</updated>
  <author>
    <name>InkLeaf EPUB Reader</name>
  </author>
  <link rel="self" href="${escapeXml(origin)}/api/opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
  <link rel="start" href="${escapeXml(origin)}/api/opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
  <link rel="search" href="${escapeXml(origin)}/api/opds/opensearch.xml" type="application/opensearchdescription+xml"/>
  <entry>
    <title>全部书籍</title>
    <id>urn:inkleaf:opds:all</id>
    <updated>${now}</updated>
    <content type="text">按最近阅读与添加时间排列的全部 EPUB 书籍</content>
    <link rel="subsection" href="${escapeXml(origin)}/api/opds?catalog=all" type="application/atom+xml;profile=opds-catalog;kind=acquisition"/>
  </entry>
  <entry>
    <title>最近阅读</title>
    <id>urn:inkleaf:opds:recent</id>
    <updated>${now}</updated>
    <content type="text">近期打开或同步过进度的书籍</content>
    <link rel="subsection" href="${escapeXml(origin)}/api/opds?catalog=recent" type="application/atom+xml;profile=opds-catalog;kind=acquisition"/>
  </entry>
</feed>`;
}

export function generateOpdsBooksFeed(params: {
  origin: string;
  selfUrl: string;
  id: string;
  title: string;
  books: Book[];
}): string {
  const now = isoDate();
  const entriesXml = params.books
    .map((book) => {
      const coverLink = book.cover_path
        ? `\n    <link rel="http://opds-spec.org/image" href="${escapeXml(params.origin)}/api/books/${encodeURIComponent(book.id)}/cover" type="image/jpeg"/>\n    <link rel="http://opds-spec.org/image/thumbnail" href="${escapeXml(params.origin)}/api/books/${encodeURIComponent(book.id)}/cover" type="image/jpeg"/>`
        : "";
      return `  <entry>
    <id>urn:inkleaf:book:${escapeXml(book.id)}</id>
    <title>${escapeXml(book.title)}</title>
    <author>
      <name>${escapeXml(book.author || "未知作者")}</name>
    </author>
    <updated>${isoDate(book.progress_updated_at || book.created_at)}</updated>
    <summary type="text">${escapeXml(book.description || `${book.author} · 进度 ${Math.round(book.percentage || 0)}%`)}</summary>${coverLink}
    <link rel="http://opds-spec.org/acquisition" href="${escapeXml(params.origin)}/api/books/${encodeURIComponent(book.id)}/file" type="application/epub+zip"/>
  </entry>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog">
  <id>${escapeXml(params.id)}</id>
  <title>${escapeXml(params.title)}</title>
  <updated>${now}</updated>
  <link rel="self" href="${escapeXml(params.selfUrl)}" type="application/atom+xml;profile=opds-catalog;kind=acquisition"/>
  <link rel="start" href="${escapeXml(params.origin)}/api/opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
  <link rel="search" href="${escapeXml(params.origin)}/api/opds/opensearch.xml" type="application/opensearchdescription+xml"/>
${entriesXml}
</feed>`;
}

export function generateOpenSearchXml(origin: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">
  <ShortName>墨笺书库</ShortName>
  <Description>搜索本地墨笺 EPUB 书库</Description>
  <Url type="application/atom+xml;profile=opds-catalog;kind=acquisition" template="${escapeXml(origin)}/api/opds?catalog=search&amp;q={searchTerms}"/>
</OpenSearchDescription>`;
}

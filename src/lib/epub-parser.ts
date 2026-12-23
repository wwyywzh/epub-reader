import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import fs from "node:fs";
import path from "node:path";
import { EpubChapter, SearchMatch } from "./types";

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

function extractTextValue(val: unknown): string {
  if (typeof val === "string") return val.trim();
  if (typeof val === "number") return String(val);
  if (Array.isArray(val)) {
    return val.map(extractTextValue).filter(Boolean).join(", ");
  }
  if (val && typeof val === "object" && "#text" in val) {
    return extractTextValue((val as Record<string, unknown>)["#text"]);
  }
  return "";
}

function safeDecodeURIComponent(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function resolveZipPath(baseDir: string, href: string): string {
  const cleanHref = safeDecodeURIComponent(href.split("#")[0].split("?")[0]);
  if (cleanHref.startsWith("/")) {
    return path.posix.normalize(cleanHref.replace(/^\/+/, "")).replace(/^(\.\/|\/)+/, "");
  }
  const joined =
    !baseDir || baseDir === "."
      ? path.posix.normalize(cleanHref)
      : path.posix.normalize(path.posix.join(baseDir, cleanHref));
  return joined.replace(/^(\.\/|\/)+/, "");
}

function getZipFile(zip: JSZip, targetPath: string): JSZip.JSZipObject | null {
  const normalized = targetPath.replace(/^(\.\/|\/)+/, "");
  const exact = zip.file(normalized);
  if (exact && !exact.dir) return exact;

  const encoded = encodeURI(normalized);
  const byEncoded = zip.file(encoded);
  if (byEncoded && !byEncoded.dir) return byEncoded;

  const lowerTarget = normalized.toLowerCase();
  for (const [key, entry] of Object.entries(zip.files)) {
    if (!entry.dir && key.replace(/^(\.\/|\/)+/, "").toLowerCase() === lowerTarget) {
      return entry;
    }
  }
  return null;
}

function decodeNumericEntity(cp: number): string {
  if (cp > 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff)) {
    return String.fromCodePoint(cp);
  }
  return "";
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|br|tr|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&ldquo;/gi, "\u201c")
    .replace(/&rdquo;/gi, "\u201d")
    .replace(/&lsquo;/gi, "\u2018")
    .replace(/&rsquo;/gi, "\u2019")
    .replace(/&mdash;/gi, "\u2014")
    .replace(/&ndash;/gi, "\u2013")
    .replace(/&hellip;/gi, "\u2026")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      decodeNumericEntity(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, code) => decodeNumericEntity(parseInt(code, 10)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export interface ParsedEpubMeta {
  title: string;
  author: string;
  description: string;
  language: string;
  coverBuffer: Buffer | null;
  coverExt: string | null;
}

async function loadOpf(zip: JSZip) {
  const containerFile = getZipFile(zip, "META-INF/container.xml");
  if (!containerFile) {
    throw new Error("无效的 EPUB 文件：缺少 META-INF/container.xml");
  }
  const containerXml = await containerFile.async("string");
  const container = xmlParser.parse(containerXml);
  const rootfiles = toArray(container?.container?.rootfiles?.rootfile);
  const opfPath = rootfiles[0]?.["@_full-path"];
  if (!opfPath) {
    throw new Error("无效的 EPUB 文件：无法定位 OPF 清单");
  }

  const opfFile = getZipFile(zip, opfPath);
  if (!opfFile) {
    throw new Error(`无效的 EPUB 文件：缺少 ${opfPath}`);
  }
  const opfXml = await opfFile.async("string");
  const opf = xmlParser.parse(opfXml);
  const opfDir = path.posix.dirname(opfPath);
  return { opf, opfDir };
}

export async function parseEpubMetadata(
  buffer: Buffer,
  fallbackTitle: string
): Promise<ParsedEpubMeta> {
  const zip = await JSZip.loadAsync(buffer);
  const { opf, opfDir } = await loadOpf(zip);

  const pkg = opf?.package ?? {};
  const metadata = pkg.metadata ?? {};
  const manifestItems = toArray(pkg.manifest?.item);

  const title = extractTextValue(metadata.title) || fallbackTitle;
  const author = extractTextValue(metadata.creator) || "未知作者";
  const description = stripHtmlToText(extractTextValue(metadata.description));
  const language = extractTextValue(metadata.language) || "";

  // Locate cover image: EPUB3 properties="cover-image" OR EPUB2 <meta name="cover" content="id">
  let coverItem = manifestItems.find(
    (item) =>
      typeof item?.["@_properties"] === "string" &&
      item["@_properties"].split(/\s+/).includes("cover-image")
  );

  if (!coverItem) {
    const metas = toArray(metadata.meta);
    const coverMeta = metas.find((m) => m?.["@_name"] === "cover");
    const coverId = coverMeta?.["@_content"];
    if (coverId) {
      coverItem = manifestItems.find((item) => item?.["@_id"] === coverId);
    }
  }

  if (!coverItem) {
    coverItem = manifestItems.find(
      (item) =>
        typeof item?.["@_media-type"] === "string" &&
        item["@_media-type"].startsWith("image/") &&
        /cover/i.test(String(item?.["@_id"] || "") + String(item?.["@_href"] || ""))
    );
  }

  let coverBuffer: Buffer | null = null;
  let coverExt: string | null = null;

  if (coverItem?.["@_href"]) {
    const coverZipPath = resolveZipPath(opfDir, coverItem["@_href"]);
    const file = getZipFile(zip, coverZipPath);
    if (file) {
      coverBuffer = await file.async("nodebuffer");
      const mediaType = String(coverItem["@_media-type"] || "");
      if (mediaType.includes("png")) coverExt = "png";
      else if (mediaType.includes("webp")) coverExt = "webp";
      else if (mediaType.includes("gif")) coverExt = "gif";
      else coverExt = "jpg";
    }
  }

  return {
    title,
    author,
    description,
    language,
    coverBuffer,
    coverExt,
  };
}

async function buildTocTitleMap(
  zip: JSZip,
  opfDir: string,
  manifestItems: Array<Record<string, string>>
): Promise<Map<string, string>> {
  const map = new Map<string, string>();

  // Try EPUB3 nav
  const navItem = manifestItems.find(
    (i) =>
      typeof i?.["@_properties"] === "string" &&
      i["@_properties"].split(/\s+/).includes("nav")
  );
  if (navItem?.["@_href"]) {
    const navPath = resolveZipPath(opfDir, navItem["@_href"]);
    const navFile = getZipFile(zip, navPath);
    if (navFile) {
      const navHtml = await navFile.async("string");
      const navDir = path.posix.dirname(navPath);
      const tocNavMatch = navHtml.match(
        /<nav\b[^>]*\btype=["'][^"']*\btoc\b[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i
      );
      const navSection = tocNavMatch ? tocNavMatch[1] : navHtml;
      const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = linkRegex.exec(navSection)) !== null) {
        const target = resolveZipPath(navDir, m[1]);
        const label = stripHtmlToText(m[2]);
        if (label && !map.has(target)) {
          map.set(target, label);
        }
      }
      if (map.size > 0) return map;
    }
  }

  // Fallback EPUB2 NCX
  const ncxItem = manifestItems.find(
    (i) => i?.["@_media-type"] === "application/x-dtbncx+xml"
  );
  if (ncxItem?.["@_href"]) {
    const ncxPath = resolveZipPath(opfDir, ncxItem["@_href"]);
    const ncxFile = getZipFile(zip, ncxPath);
    if (ncxFile) {
      const ncxXml = await ncxFile.async("string");
      const ncx = xmlParser.parse(ncxXml);
      const ncxDir = path.posix.dirname(ncxPath);

      const walk = (points: unknown) => {
        for (const pt of toArray(points as Record<string, unknown>[])) {
          const label = extractTextValue(
            (pt?.navLabel as Record<string, unknown>)?.text
          );
          const src = (pt?.content as Record<string, string>)?.["@_src"];
          if (label && src) {
            const target = resolveZipPath(ncxDir, src);
            if (!map.has(target)) map.set(target, label);
          }
          if (pt?.navPoint) walk(pt.navPoint);
        }
      };
      walk(ncx?.ncx?.navMap?.navPoint);
    }
  }

  return map;
}

export async function extractEpubChapters(
  filePath: string
): Promise<EpubChapter[]> {
  const buf = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buf);
  const { opf, opfDir } = await loadOpf(zip);

  const pkg = opf?.package ?? {};
  const manifestItems = toArray(pkg.manifest?.item) as Array<
    Record<string, string>
  >;
  const manifestById = new Map<string, Record<string, string>>();
  for (const item of manifestItems) {
    if (item?.["@_id"]) manifestById.set(item["@_id"], item);
  }

  const tocMap = await buildTocTitleMap(zip, opfDir, manifestItems);
  const spineRefs = toArray(pkg.spine?.itemref) as Array<
    Record<string, string>
  >;

  const chapters: EpubChapter[] = [];
  for (let i = 0; i < spineRefs.length; i++) {
    const idref = spineRefs[i]?.["@_idref"];
    if (!idref) continue;
    const item = manifestById.get(idref);
    if (!item?.["@_href"]) continue;

    const fullPath = resolveZipPath(opfDir, item["@_href"]);
    const file = getZipFile(zip, fullPath);
    if (!file) continue;

    const html = await file.async("string");
    const text = stripHtmlToText(html);
    const title = tocMap.get(fullPath) || `第 ${i + 1} 节`;

    chapters.push({
      index: i,
      href: item["@_href"],
      title,
      text,
    });
  }

  return chapters;
}

export async function searchEpubText(
  filePath: string,
  query: string,
  maxResults = 40
): Promise<SearchMatch[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const chapters = await extractEpubChapters(filePath);
  const lowerQuery = trimmed.toLowerCase();
  const results: SearchMatch[] = [];

  for (const ch of chapters) {
    if (results.length >= maxResults) break;
    const lowerText = ch.text.toLowerCase();
    let startIdx = 0;
    let matchesInChapter = 0;

    while (
      results.length < maxResults &&
      matchesInChapter < 5
    ) {
      const idx = lowerText.indexOf(lowerQuery, startIdx);
      if (idx === -1) break;

      const excerptStart = Math.max(0, idx - 45);
      const excerptEnd = Math.min(ch.text.length, idx + trimmed.length + 65);
      const prefix = excerptStart > 0 ? "…" : "";
      const suffix = excerptEnd < ch.text.length ? "…" : "";
      const excerpt =
        prefix + ch.text.slice(excerptStart, excerptEnd).replace(/\n+/g, " ") + suffix;

      results.push({
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        href: ch.href,
        excerpt,
      });

      startIdx = idx + trimmed.length;
      matchesInChapter++;
    }
  }

  return results;
}

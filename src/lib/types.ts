export interface Book {
  id: string;
  title: string;
  author: string;
  description: string;
  language: string;
  file_path: string;
  cover_path: string | null;
  file_size: number;
  created_at: number;
  last_opened_at: number | null;
  // Joined from reading_progress
  cfi?: string | null;
  percentage?: number;
  chapter_title?: string | null;
  progress_updated_at?: number | null;
}

export interface ReadingProgress {
  book_id: string;
  cfi: string;
  percentage: number;
  chapter_title: string;
  spine_index: number;
  updated_at: number;
}

export interface Bookmark {
  id: string;
  book_id: string;
  cfi: string;
  label: string;
  percentage: number;
  created_at: number;
}

export type HighlightColor = "yellow" | "green" | "blue" | "pink";

export interface Highlight {
  id: string;
  book_id: string;
  cfi_range: string;
  text: string;
  note: string;
  color: HighlightColor;
  chapter_title: string;
  created_at: number;
  updated_at: number;
}

export type ReaderTheme = "light" | "sepia" | "dark";
export type ReaderFlow = "paginated" | "scrolled";
export type ReaderFont = "system" | "serif" | "sans";

export interface ReaderSettings {
  theme: ReaderTheme;
  flow: ReaderFlow;
  fontFamily: ReaderFont;
  fontSize: number; // 14 - 28
  lineHeight: number; // 1.4 - 2.2
  marginHorizontal: number; // 8 - 120
  spread: "auto" | "none"; // desktop 2-column vs 1-column
}

export interface AiSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
}

export interface AiSettingsPublic {
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
  model: string;
  systemPrompt: string;
}

export interface AiMessage {
  id: string;
  book_id: string;
  role: "user" | "assistant";
  content: string;
  context_text?: string | null;
  chapter_title?: string | null;
  created_at: number;
}

export interface EpubChapter {
  index: number;
  href: string;
  title: string;
  text: string;
}

export interface SearchMatch {
  chapterIndex: number;
  chapterTitle: string;
  href: string;
  excerpt: string;
}

export interface OpdsSource {
  id: string;
  name: string;
  url: string;
  username: string;
  password: string;
  created_at: number;
}

export interface OpdsSourcePublic {
  id: string;
  name: string;
  url: string;
  username: string;
  hasPassword: boolean;
  created_at: number;
}

export interface OpdsAcquisitionLink {
  href: string;
  type: string;
  title?: string;
}

export interface OpdsEntry {
  id: string;
  title: string;
  author: string;
  summary: string;
  coverUrl: string | null;
  navigationHref: string | null;
  epubLinks: OpdsAcquisitionLink[];
  updated?: string;
}

export interface OpdsFeed {
  title: string;
  url: string;
  kind: "navigation" | "acquisition";
  entries: OpdsEntry[];
  nextUrl: string | null;
  prevUrl: string | null;
  searchUrl: string | null;
}

export type TtsProvider = "edge" | "openai" | "deepgram" | "browser";

export interface TtsSettings {
  provider: TtsProvider;
  edgeVoice: string;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  openaiVoice: string;
  deepgramBaseUrl: string;
  deepgramApiKey: string;
  deepgramVoice: string;
  rate: number; // 0.75 - 2.0
}

export interface TtsSettingsPublic {
  provider: TtsProvider;
  edgeVoice: string;
  openaiBaseUrl: string;
  hasOpenaiApiKey: boolean;
  openaiApiKeyPreview: string;
  openaiModel: string;
  openaiVoice: string;
  deepgramBaseUrl: string;
  hasDeepgramApiKey: boolean;
  deepgramApiKeyPreview: string;
  deepgramVoice: string;
  rate: number;
}

export const EDGE_TTS_VOICES = [
  { id: "zh-CN-XiaoxiaoNeural", label: "晓晓（中文女声 · 温暖自然）" },
  { id: "zh-CN-YunxiNeural", label: "云希（中文男声 · 阳光叙事）" },
  { id: "zh-CN-YunjianNeural", label: "云健（中文男声 · 沉稳播音）" },
  { id: "zh-CN-XiaoyiNeural", label: "晓伊（中文女声 · 温柔清亮）" },
  { id: "zh-CN-YunyangNeural", label: "云扬（中文男声 · 新闻解说）" },
  { id: "zh-TW-HsiaoChenNeural", label: "曉臻（繁體中文女聲）" },
  { id: "en-US-AriaNeural", label: "Aria (English Female)" },
  { id: "en-US-GuyNeural", label: "Guy (English Male)" },
] as const;

export const DEEPGRAM_TTS_VOICES = [
  // Aura-2 (/v1/speak)
  { id: "aura-2-thalia-en", label: "Thalia（Aura-2 · 英文女声 · 清晰自然）", group: "Aura-2" },
  { id: "aura-2-andromeda-en", label: "Andromeda（Aura-2 · 英文女声 · 富有表现力）", group: "Aura-2" },
  { id: "aura-2-helena-en", label: "Helena（Aura-2 · 英文女声 · 温暖亲切）", group: "Aura-2" },
  { id: "aura-2-apollo-en", label: "Apollo（Aura-2 · 英文男声 · 自信沉稳）", group: "Aura-2" },
  { id: "aura-2-arcas-en", label: "Arcas（Aura-2 · 英文男声 · 流畅自然）", group: "Aura-2" },
  { id: "aura-2-aries-en", label: "Aries（Aura-2 · 英文男声 · 温暖有力）", group: "Aura-2" },
  { id: "aura-2-ama-ja", label: "Ama（Aura-2 · 日语女声）", group: "Aura-2" },
  // Flux TTS (/v2/speak)
  { id: "flux-lijuan-zh", label: "Lijuan（Flux · 中文女声 · 清晰温婉）", group: "Flux" },
  { id: "flux-wenjing-zh", label: "Wenjing（Flux · 中文女声 · 温暖柔和）", group: "Flux" },
  { id: "flux-haoran-zh", label: "Haoran（Flux · 中文男声 · 沉稳叙事）", group: "Flux" },
  { id: "flux-bo-zh", label: "Bo（Flux · 中文男声 · 温暖自然）", group: "Flux" },
  { id: "flux-chiaying-zh", label: "Chiaying（Flux · 台灣國語女聲）", group: "Flux" },
  { id: "flux-manlok-zh", label: "Manlok（Flux · 粵語男聲）", group: "Flux" },
  { id: "flux-haley-en", label: "Haley（Flux · 英文女声）", group: "Flux" },
  { id: "flux-alexis-en", label: "Alexis（Flux · 英文女声）", group: "Flux" },
  { id: "flux-kit-en", label: "Kit（Flux · 英文男声）", group: "Flux" },
] as const;

export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  provider: "edge",
  edgeVoice: "zh-CN-XiaoxiaoNeural",
  openaiBaseUrl: "",
  openaiApiKey: "",
  openaiModel: "tts-1",
  openaiVoice: "alloy",
  deepgramBaseUrl: "https://api.deepgram.com",
  deepgramApiKey: "",
  deepgramVoice: "aura-2-thalia-en",
  rate: 1.0,
};

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: "light",
  flow: "paginated",
  fontFamily: "serif",
  fontSize: 18,
  lineHeight: 1.75,
  marginHorizontal: 40,
  spread: "auto",
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
  systemPrompt:
    "你是一位博学、克制且善于启发思考的电子书伴读助手。请结合书籍上下文，用清晰、自然的中文回答读者的问题。",
};

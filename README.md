# 墨笺 · InkLeaf EPUB 阅读器

一款面向**本地服务器部署、单用户自用**的 EPUB 电子书 Web 阅读器，支持手机与电脑跨设备阅读进度同步、SQLite 单文件存储与 OpenAI 兼容协议的 AI 伴读助手。

## 核心特性

- **书架管理**：支持拖拽/批量导入 `.epub`，自动解析封面、书名、作者与目录；提供网格/列表视图、最近阅读卡片与书库搜索。
- **双端阅读体验**：
  - 支持**左右分页**与**上下连续滚动**，自定义日间/护眼/夜间主题、字体、字号、行距及桌面端单/双栏。
  - **电脑端**：`←`/`→` 快捷键翻页、边缘点击翻页。
  - **手机端**：左/中/右三区点击、左右滑动翻页、支持 PWA「添加到主屏幕」沉浸式阅读。
- **跨设备进度同步**：基于 EPUB 标准 **CFI** 精确定位并持久化到 SQLite，手机和电脑不同屏幕/字号也能精准对齐；支持 IndexedDB 离线缓存，断网续读、联网自动补同步。
- **书签、划线与全书搜索**：支持一键书签、四色文本高亮与批注笔记、服务端全书关键词搜索。
- **AI 伴读助手（OpenAI 兼容协议）**：
  - 划词即用：**解释**、**翻译**、**提炼**、**引用提问**。
  - 侧边栏伴读：**总结本章**（结果自动缓存至 SQLite）、**防剧透前情提要**（仅基于已读章节）、多轮章节问答。
  - 网页设置页可视化配置 `Base URL` / `API Key` / `Model`，兼容 OpenAI、DeepSeek、OpenRouter 及本地 **Ollama / LM Studio**，支持一键测试连通性。
- **听书（四引擎 TTS 朗读）**：
  - 支持 **Edge 免费神经语音**（晓晓/云希等中英文音色）、**OpenAI 兼容 `/v1/audio/speech`**（兼容云端及本地 Kokoro-FastAPI / CosyVoice）、**Deepgram TTS**（支持 Aura-2 `/v1/speak` 与 Flux TTS `/v2/speak` 中英文多语种音色）与**浏览器原生 TTS** 一键切换。
  - 支持按句切分 + 后台预加载队列无缝连播、自动切章并同步阅读进度、语速调节（0.75x–2.0x）、睡眠定时器（15/30/60 分钟或播完本章）及手机锁屏 Media Session 线控。
- **OPDS 双向集成**：
  - **OPDS 客户端（`/opds`）**：支持添加多个 OPDS 1.2 (Atom XML) / OPDS 2.0 (JSON) 书源（如 Calibre-Web、Komga、Standard Ebooks、Project Gutenberg，支持 Basic Auth），站内浏览目录、搜索并一键导入 EPUB 到本地书架。
  - **OPDS 服务端（`/api/opds`）**：将本地书库发布为标准 OPDS 1.2 Atom Feed（含 OpenSearch 搜索与 Basic Auth），可直接被 KOReader、静读天下（Moon+ Reader）等客户端订阅下载。
- **墨水屏专版（`/eink`）**：专为 Kindle Paperwhite 4、Kobo、PocketBook 等老旧 WebKit 墨水屏浏览器打造，纯服务端 HTML + 经典 CSS 高对比度黑白排版（零 React/JS 依赖），支持自动识别 User-Agent 跳转、服务端分页、目录跳转、四档字号，并与手机/电脑端共用 SQLite 阅读进度实时双向同步（访问 `/?mode=full` 可切回完整版）。
- **零外部依赖**：数据全部存储在 `./data` 目录（`reader.db` + `books/` + `covers/`），方便备份与迁移；支持可选访问密码保护。

## 快速启动

### 方式一：Node.js 直接运行（推荐 Node 20/22）

```bash
npm install
npm run build
npm run start
```

启动后服务默认监听 `0.0.0.0:3000`：
- 本机访问：`http://localhost:3000`
- 同一局域网内的手机/平板访问：`http://<你的电脑局域网IP>:3000`

### 方式二：Docker Compose 一键部署

```bash
docker compose up -d --build
```

所有书籍、封面、阅读进度与笔记均持久化在宿主机 `./data` 目录中。

## 环境变量（可选）

参考 `.env.example`：
- `DATA_DIR`：数据存储目录，默认 `./data`
- `ACCESS_PASSWORD`：访问密码（留空则免登录；也可在网页设置中开关）
- `OPENAI_BASE_URL` / `OPENAI_API_KEY` / `OPENAI_MODEL`：AI 接口默认值（也可直接在网页右上角「设置」中配置）
- `DEEPGRAM_BASE_URL` / `DEEPGRAM_API_KEY`：Deepgram TTS 默认配置（也可直接在网页右上角「设置」中配置）

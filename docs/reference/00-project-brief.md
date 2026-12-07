# 00 — Project Brief & Decision Record

> 版本：v0.2 · 2026-12-06 · 設計提案；AI Provider 相容性需求更新，未宣稱實作或部署驗證

## 1. 專案定位

暫名 **ImageGraph — Personal Semantic Booru**。目標是讓使用者將自己收藏的二次元圖片保存於 Booru，並由獨立的 Go Multi-process Processing Engine 建立圖片向量、AI 認知與可探索的 Knowledge Graph。參考 Headroom 的實體與關聯資料模型，但不依賴 Headroom 本身，也不是要搜尋或蒐集網路上的新圖片。

核心原則：**Booru 保存收藏，Processing 保存對收藏的理解。** 使用者可從一張圖片出發，探索其他相似圖片、共同角色、作品、畫師、服裝、構圖、氛圍等關聯，最後以自製 UI 呈現。

## 2. 已確立的需求

- 主程式與 Processing 使用 Go，不以 Python 作為專案執行環境的必要依賴。
- 真正的 OS Multi-process：獨立 PID、長期運行的 Worker、故障隔離、可監控的 Process Lifecycle；Goroutine 用於各程序內部並行。
- 採 Moebooru 管理原圖、Post、Tag 與 Metadata；Processing 不重造 Booru，也不直接修改其資料表。
- Processing 使用獨立的 PostgreSQL Database，保存 AI 分析、Embedding、圖片關係與任務狀態。
- Frontend 上傳經 Processing API；Broker 解耦提交與執行。每一項處理都有可查詢的狀態及進度。
- AI 功能、Provider 連線與 Model Profile 必須模組化。Embedding（全圖、區域、文字、圖文混合）及 Recognition 等能力皆可獨立選擇本機或外部 API，支援 Groq、OpenRouter、LiteLLM、Ollama、vLLM、OpenAI 及自訂相容 Endpoint，依各端點實際能力驗證；不強制本機 GPU 或特定模型。支援 TLS、CA、mTLS、認證及連線設定，外部資料傳輸需明確授權。
- Watchdog 主要偵測圖片非預期遺失、損壞與主動刪除，避免關聯資料與收藏狀態脫節。
- 最終自行開發 UI，支援 Graph View、圖片瀏覽、相似搜尋與處理進度。

## 3. 技術決策紀錄

| 項目 | 目前方向 | 決策狀態 |
|---|---|---|
| Processing | Go / os/exec / Worker Pool | 已確立 |
| Booru | Moebooru（Ruby on Rails / PostgreSQL） | 已選定，待整合驗證 |
| 原圖儲存 | Docker Volume；未來可用 S3 或 Volume 抽象 | 已確立方向 |
| Broker | NATS JetStream，而非直接從瀏覽器連線 | 推薦預設，尚可調整 |
| Processing DB | PostgreSQL + pgvector；與 Booru DB 邏輯分離 | 已確立方向 |
| Graph | PostgreSQL Node/Edge Tables；先不導入 Neo4j | 推薦預設 |
| AI | Bring Your Own AI Provider（含外部多模態 Embedding）；Qwen3-VL-Embedding-2B、VLM / WD Tagger 等僅為候選 | 模組化與外部 Provider 支援已確認；實際模型與 API 待驗證 |
| API | REST + SSE | 推薦預設 |
| UI | React + TypeScript；Sigma.js 為候選 | 後續階段 |
| Deployment | Docker Compose，先單機 | 推薦預設 |
| Observability | Structured Logs、Prometheus Metrics | 推薦預設 |

JetStream 是目前的設計基準，不代表 Valkey Streams 永久排除。若需要快取、Session 或 Rate Limiting，後續才評估 Valkey。

## 4. MVP 與非目標

MVP 先完成獨立 Processing API、真正的 Process Supervisor、持久化 Jobs、JetStream、Mock Provider、進度追蹤，再接 Moebooru 與實際 AI。提供能以 Post ID 查詢向量、認知與局部關聯圖的 API 即可，不要求完整 UI。

第一版不做：自建 Booru、修改 Moebooru 核心、原生 S3 Adapter、Kubernetes、多主機 HA、Neo4j、全庫即時 3D 視覺化、訓練模型。暫不對影片或動畫做完整逐格分析。圖片大小、格式與收藏規模上限應在實作前明確設定。

## 5. 成功標準

- 一張新圖片可從提交、正式儲存、向量化與 AI 識別，走到可查詢的關聯結果。
- 處理失敗不會刪除或阻塞已成功保存的原圖；Worker Crash 或服務重啟後可續跑。
- 直接在 Booru 新增、刪除或變更圖片時，Processing 可透過同步補齊或停用相關認知。
- 儲存服務失聯不會被誤判為全部刪除；缺失資料可告警，找回同內容圖片時能重用有效分析結果。
- 同一任務重複派送不會產生重複 Post（在 Booru 能查證時）、有效向量或邊；無法查證的上傳進入待人工對帳狀態。
- 可替換不同 AI Endpoint；模型版本及資料來源可追溯；不混用不同向量空間。
- 提供可衡量的 Single Process / Goroutine / Multi-process 對照實驗，而非預設多程序一定更快。

## 6. 重要未決事項

Moebooru 的上傳認證、重複圖片回應、軟刪除與硬刪除、增量同步 API、原始 JPEG 是否被轉換；實際模型 Endpoint 協定及維度；Graph 相似度門檻、Worker 數量、保留期限及使用者確認政策。這些都不能視為已驗證功能。

## 7. 文件索引

- [01 — System Architecture](01-system-architecture.md)
- [02 — Multi-process Runtime & Messaging](02-processing-runtime.md)
- [03 — Booru Integration & Watchdog](03-booru-integrity.md)
- [04 — AI Provider & Processing Pipeline](04-ai-providers.md)
- [05 — Data Model & Knowledge Graph](05-data-knowledge-graph.md)
- [06 — API, Monitoring & UI](06-api-and-ui.md)
- [07 — Roadmap & Validation](07-roadmap-testing.md)
- [08 — Project Instructions](08-project-instructions.md)：可貼入 ChatGPT Project Instructions 或提供給 Coding Agent 的英文指示。

所有報告屬設計基準；後續變更請同步維護本決策紀錄，避免各報告互相矛盾。

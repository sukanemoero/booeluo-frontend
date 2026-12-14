# 09 — Frontend UI & Navigation Plan

> v0.1 · 2026-12-06 · booeluo / ImageGraph · Supplemental Knowledge (P6)
> 文件性質：產品需求與 UI 資訊架構，非已實作頁面或正式視覺設計稿。
> 與 00、06、08 共同閱讀。新增本文件即可，不必替換原有 Knowledge。

## 0. Decision status & precedence

- Confirmed：傳統 Booru 一般存取功能不可被 AI 取代；上傳整合至同一頁面，支援單張及多張並行上傳，頁內有含縮圖的進度框。
- Target：以下頁面與資料呈現、全域上傳面板、跨頁導航、degraded behavior 為建議產品設計。
- Candidate：前端函式庫、降維與圖譜渲染工具、版面與路由名稱，均非定案。
- Open：pinned Moebooru 的各項 API/權限能力、行動裝置細部設計、畫面效能與管理設定方式。

本文件補充舊版 06 的 Future UI；有衝突時，以本文件中已確認的 UI 需求為準。08 的 Go、role-specific binaries、資料所有權、BYOP 及 P0–P6 開發順序仍有效。上傳細節以 10、11 為準。原生 Moebooru 介面仍可保留，但上傳不得繞過安全閘門。

## 1. Product direction — Booru-first, AI-enhanced

booeluo 先是一個好用的私人 Booru Client，再是一個 Semantic Image Explorer。預設首頁為 Posts，使用原生 Booru Tag Search 的語意。自然語言、以圖搜圖、圖譜與向量地圖都是明確切換的增強功能，不偷偷改寫傳統搜尋。

只要 Booru 與授權 API/BFF 可用，未分析、尚未同步至 Processing、AI 停用或 Provider 失聯的 Post 都可正常瀏覽、搜尋、下載與授權編輯。上傳也不依賴 AI，但仍需通過 P1 的安全與持久化條件。若 Processing API 完全不可用，原生 Booru 瀏覽仍可作獨立入口（Booru 可用時）；不承諾所有服務故障時都能上傳。

## 2. Sitemap and navigation

主導航四區：Library、Explore、Processing、System。相關功能優先整合為同一頁的 tabs、drawer 或 modal；不為每項操作建立獨立路由。Post Detail、Job Detail、Entity Detail 為深層入口，不必占據側欄。以下完整頁面清單是目標範圍，不是都必須在第一版完成。

```mermaid
flowchart TD
    ROOT[booeluo UI] --> LIB[Library]
    ROOT --> EXP[Explore]
    ROOT --> PROC[Processing]
    ROOT --> SYS[System]
    LIB --> POSTS[Posts - default home]
    LIB --> UP[Unified Upload]
    LIB --> TAGS[Tags]
    LIB --> POOLS[Pools]
    LIB --> FAV[Favorites]
    LIB --> HIST[History]
    POSTS --> PD[Post Detail]
    TAGS --> TD[Tag Detail]
    POOLS --> PL[Pool Detail]
    UP --> QUEUE[Integrated thumbnail progress panel]
    EXP --> SEARCH[Search]
    EXP --> GRAPH[Knowledge Graph]
    EXP --> ATLAS[Embedding Atlas]
    EXP --> ENTITY[Entity Explorer]
    EXP --> DISC[Discovery and Clusters]
    EXP --> COMP[Image Comparison]
    ENTITY --> CHAR[Characters]
    ENTITY --> WORK[Works]
    ENTITY --> ART[Artists]
    ENTITY --> CON[Concepts]
    PROC --> JOB[Jobs]
    JOB --> JD[Job Detail]
    PROC --> REVIEW[Review Center]
    PROC --> WB[Writeback]
    PROC --> EVAL[Evaluation and Usage]
    SYS --> HEALTH[System Overview]
    SYS --> WK[Workers and Queue]
    SYS --> AI[AI Configuration and Policies]
    SYS --> INT[Storage and Integrity]
    SYS --> LOG[Logs and Events]
    SYS --> USER[Users and Permissions]
    SYS --> SET[Settings]
```

### 2.1 Library — traditional Booru

| Page / subpage | 功能 |
|---|---|
| Posts | 縮圖 Gallery、分頁、排序、新圖/隨機、標籤與排除條件、進階搜尋（依 API）、Tag autocomplete、回到搜尋保留位置 |
| Post Detail | 預覽與原圖、下載、正式 Tag、來源、Rating、尺寸、格式、Post ID、手動編輯與授權刪除；附加 AI 分頁 |
| Upload | 單張/多張/資料夾/拖曳/貼上、共用與個別 Metadata、並行上傳、同頁縮圖進度框與例外處理；詳見 10/11 |
| Tags / Tag Detail | 標籤搜尋、類型、相關圖片、Alias / Implication 管理（依支援） |
| Pools / Pool Detail | 自訂集合、加入移除圖片、排序（依支援） |
| Favorites | 使用者收藏、加入/取消收藏（依支援） |
| History | 上傳、編輯紀錄；瀏覽歷史若有需求再評估，注意個人隱私 |

Booru 原生 Parent/Child 關係與 AI 相似/身分關係必須區分；Favorites、Pools、Alias、Implication、Rating、進階搜尋及使用者權限須對 pinned 版本驗證。不能因 API 不足而直接寫 Booru 資料表或默默實作另一套正式資料庫。

### 2.2 Explore — semantic intelligence

| Page / subpage | 功能 |
|---|---|
| Search | 文字語意、全圖/區域以圖搜圖、Tag + vector hybrid；明確顯示所選搜尋模式與 profile |
| Knowledge Graph | 圖片、角色、作品、概念節點；縮圖、edge 類型、來源、候選/已確認狀態、權重；有界 1–2 hop 展開 |
| Embedding Atlas | 各向量空間的 2D 投影、群組、縮放、框選、縮圖預覽、選取集合回到 Gallery |
| Characters / Character Detail | 命名及匿名角色、候選圖片、region、服裝變體、相關作品、證據 |
| Works / Work Detail | 作品、角色、相關圖片，區別作品、系列、同人圖與來源 |
| Artists | 有可靠來源的畫師及相關收藏；不把模型猜測當畫師身分 |
| Concepts | 場景、畫風、構圖、氛圍等語意概念 |
| Discovery / Clusters | 新發現關聯、匿名實體、版本化自動分群，避免將 cluster 直接視為真實身分 |
| Comparison | 多圖片與局部並排、支持/反對/不可見證據、同角色與同作品各自判定、人工修正 |

### 2.3 Processing — jobs and reviews

| Page / subpage | 功能 |
|---|---|
| Jobs / Job Detail | workflow/step DAG、排隊、執行、retry_wait、blocked、partial、canceled、superseded 等；嘗試次數、時間、來源、錯誤 |
| Review Center | AI 候選 Tag、角色、作品、匿名命名、群組合併與拆分、人工拒絕與修正 |
| Writeback | Booru Tag proposal、已寫回、衝突、失敗、待對帳及來源 ledger |
| Reprocessing | 選擇性重跑辨識、向量、語意或寫回；可整合 Jobs，不需重新上傳原圖 |
| Evaluation | 固定測試集、模型品質、hard negatives、unknown/inconclusive、結果比較 |
| Usage | Provider requests、token、估算/實際成本、latency、錯誤率、throughput |

### 2.4 System — administration

| Page / subpage | 功能 |
|---|---|
| System Overview | 服務健康、CPU/RAM/GPU（若可取得）、依賴及容量 |
| Workers & Queue | 獨立 Go roles、健康、容量、JetStream 積壓、redelivery、Outbox lag |
| AI Configuration | Provider、Model Profile、Modules、capability probe、限額與授權政策 |
| AI Policies | Prompt versions、taxonomy/routing、scoring、threshold、evidence fusion |
| Storage & Integrity | 原圖、隔離暫存、衍生檔容量；missing/corrupted/unavailable/deleted、reconcile、備份與安全事件 |
| Logs & Events | 結構化事件、trace ID、錯誤分類、受控保留 |
| Users & Permissions | 帳號、角色、使用者與管理權限 |
| Settings | UI 偏好、系統配置摘要；初期配置檔重啟生效，不假定熱更新 |

管理 UI 初期可唯讀顯示有效配置與健康；可編輯的設定、秘密管理、權限與安全審計須另定契約，不能從 UI 任意更改 Provider URL 或覆寫 immutable Profile。

## 3. Layout and key interactions

```text
+------------------------------------------------------------------+
| booeluo | Tag Search / explicit search mode | Upload | User       |
+------------+-----------------------------------------------------+
| Library    | Posts / selected route                               |
| Posts      | Filters / Sort / Pagination                         |
| Upload     |                                                     |
| Tags       | Image grid or page-specific workspace                |
| Pools      |                                                     |
| Favorites  |                                                     |
| Explore    |                                                     |
| Search     |                                                     |
| Graph      |                                                     |
| Atlas      |                          +------------------------+ |
| Entities   |                          | Global upload progress | |
| Processing |                          | count / thumbnail      | |
| System     |                          +------------------------+ |
+------------+-----------------------------------------------------+
```

桌面版建議側欄 + 頂部搜尋；行動版折疊導航及適應畫面。深色/淺色主題、鍵盤操作、可辨識文字狀態、保留搜尋與捲動位置為目標。不要只靠顏色辨認錯誤。全域 Upload Queue 面板共享同一前端 store；切換頁面不重啟傳輸，但不保證瀏覽器關閉後未受理的本機檔案仍可讀。

Post Detail 建議 tabs：Overview（原生 Booru）、AI Analysis（caption、分類、Tag 候選與 provenance、region、模型）、Related（相似/角色/作品/概念）、History（Job、Tag Writeback、人工編輯）。AI 分頁未完成時仍正常呈現原圖。AI 寫回的正式 Tag 可在傳統 Tag Search 搜尋；尚未寫回的候選須明確標示。圖譜、Atlas、Entity 與 Gallery 共享可序列化的選取條件，點選可跳回 Post 或 Entity，避免丟失上下文。

## 4. Graph vs Embedding Atlas

Graph 是具語意與證據的關係，不是向量索引本身。節點有類型、引用與 review_state；候選邊可用虛線及文字標示；向量相似度不等於同角色機率。API 限制 hop、node/edge、時間及權限，逐步擴展，不傳整庫圖譜。

Atlas 將某個相容向量空間投影至 2D。Visual、Region、Enriched、Text 分別選擇可用 space；region 點位保留對應 Post/Region。可選 UMAP 或其他方法，於後端選配 projection worker 批次計算並保存 projection revision、space_id、輸入版本、演算法及參數；不可在每次開頁全庫重算。顯示版本與覆蓋範圍；大規模採 LOD/聚合與分區查詢。2D 距離及分群是探索工具，不是正式證據或 cosine metric。投影變更可能移動舊點，需明確標版本。已刪除/不可讀資料不得由快取圖譜或 Atlas 洩漏。

## 5. Frontend and backend boundaries

```mermaid
flowchart LR
    CORE[Frontend Core] --- API[API and auth]
    API --- STATE[Shared state]
    STATE --- UI[Component system]
    UI --- ROUTE[Routing]
    CORE --- LIB[Library modules]
    API --- UP[Upload module]
    STATE --- SEARCH[Search and detail]
    STATE --- GRAPH[Graph and Atlas]
    UI --- ENTITY[Entity and review]
    ROUTE --- PROC[Processing and system]
```

Fishbone 是模組組合，不是所有頁面必經的中央 god object。前端不直接連 DB、NATS、外部 AI；Go API/BFF 透過授權 Booru Adapter 提供原生操作，透過 Processing DB 查衍生資料。Post identity 使用 instance + external_post_id，不能要求先有 asset_id。媒體路由由權限控制，不暴露磁碟路徑或管理憑證；避免快取跨使用者洩漏。SSE 持久事件 + snapshot 重同步，詳見 06/10。

| Technology | Candidate / status |
|---|---|
| React + TypeScript | 既有前端方向 |
| Vite、Tailwind、shadcn/ui | 候選 |
| TanStack Query / Zustand | Server state / client state 候選；不雙重保存業務權威狀態 |
| Sigma.js + Graphology | Graph 候選；驗證縮圖、WebGL、互動與可及性 |
| deck.gl / UMAP | Atlas 渲染 / 離線投影候選；不強制 Python |
| Virtualized masonry / grid | Gallery/Upload 大量縮圖候選 |
| ECharts、Vitest、Playwright | 監控圖表及測試候選 |
| REST / SSE、OpenAPI | 既有 API 方向 |

## 6. Proposed P6 implementation order

P6.1 基礎 Booru client（Posts、Detail、Tags、Upload、可用的 Pools/Favorites）；P6.2 Search + AI Detail；P6.3 Entity Explorer + Review；P6.4 局部 Graph；P6.5 Atlas/Discovery；P6.6 Processing/System/Integrity；P6.7 效能、無障礙及行動版。此為 P6 內部建議優先序，不取代母專案 P0–P6；P1 的基本上傳/Job 測試頁及安全驗收須提前完成。

## 7. Acceptance and open items

- AI-disabled、Provider offline、未同步 Post 都可瀏覽和原生 Tag Search；AI 子請求錯誤不拖垮整頁。
- 單頁上傳及並行、縮圖安全、每檔例外、跨頁佇列、清除列表不刪圖（10/11）。
- 使用者權限、原圖下載、手動編輯及刪除確認；人工修正不被 AI 無條件覆蓋。
- 圖譜/Atlas 有界、區分候選和已確認、分離向量空間、刪除及權限生效；雙圖比較可回答 inconclusive。
- 監控只顯示可取得的事實；無推論進度不捏造百分比或 ETA，不顯示秘密。
- 尚未驗證的 API、具體 route/schema、函式庫相容性及效能須在實作時標記。沒有正式 UI 設計稿、前端測試或 API live tests。

相關：`06-api-and-ui.md`、`05-data-knowledge-graph.md`、`04-ai-providers.md`、`10-unified-upload-and-recovery.md`、`11-upload-security-gateway.md`。不開始實作直到使用者明確要求。


## Image Detail viewport — 2026-12-14 decision

- Post Detail / Asset Detail 採固定外框及欄位比例；圖片依實際可用尺寸等比例 contain，不以圖片或分頁內容撐開視窗。桌面資訊面板獨立捲動，窄容器單欄。Fit 可放大小 Sample，但不為此自動取得原圖；原始大小 1:1 必須使用已授權且成功解碼的 Original，與獨立開啟原圖區分。
- 概覽、結構、意境、標籤、證據等一般分頁可使用縮放滑桿、按鈕、滾輪、放大後拖曳及 Fit/原始大小切換。進入主體（subjects）或關聯（related）立即鎖定手動變換並平滑恢復 Fit/置中；禁用縮放、平移、雙擊、原尺寸等入口，只允許已驗證標記的點選及原有資訊區操作。離開後從 Fit 重新啟用手動控制，不恢復舊放大位置。
- 圖片、遮罩及區域標記共用同一 stage 及 transform；保留現有標記進出、區域點選和右側 crop 動畫。圖片讀取或幾何核對失敗不畫標記；不可繞過分級、Revision、刪除及原圖授權。尊重 reduced motion，直接拖曳無動畫遲滯。此項不改 Backend API、Gallery 或浮動 Viewer 的既有操作。
- 驗收：橫直圖與小 Sample fit、Original 1:1、pan 邊界、固定容器、快速分頁切換時重設與鎖定、標記與原圖幾何一致、無未授權媒體讀取。實際瀏覽器驗收以測試結果為準。

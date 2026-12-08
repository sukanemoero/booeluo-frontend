# 07 — Implementation Roadmap, Tests & Project Risks

> v0.2 · 2026-12-06 · Integrated roadmap and acceptance plan; repository evidence required

## 1. Development Order — integrated P0–P3

**Storage first, then usable Semantic Booru, then advanced intelligence and graph.** 2026-12-06 確認：舊 P2–P6 合併為 P2、P3；不再把每個技術子模組當成一個需獨立開分支、審查、完整回歸與使用者批准的階段。需求保留，開發方式簡化。

| Phase | 交付範圍 | 結案門檻 |
|---|---|---|
| P0 — Processing Runtime | Go role binaries / Compose、PostgreSQL + pgvector、NATS、Coordinator、Outbox、durable jobs、Mock Embedding、REST/SSE | 已實作；仍依最新 acceptance 證據區分已測/未測項 |
| P1 — Storage Foundation | B1 PostgreSQL config/bootstrap/roles、B2 pinned Moebooru/adapter、B3 ingestion/verification、B4 metadata、B5 storage acceptance/backup/restore/upgrade；11 強制安全閘門 | 真實 AI-disabled 儲存、metadata、外部副作用查證、fail-closed 掃描與解碼、無繞過、資料保護、故障及還原驗收 |
| P2 — Usable Semantic Booru | BYOP、基礎 AI processing、visual/text embeddings、caption/classification/tagging、exact semantic search、基本 Library/Upload/Jobs/System UI、必要 media auth/完整性保護、Prometheus/Grafana | 可安全上傳、瀏覽/原生 Tag Search、分析、搜尋與管理工作；AI 可停用；相容向量、外部授權及故障/權限驗收 |
| P3 — Advanced Intelligence & Graph | ACG 多圖角色/作品辨識、region/enriched embeddings、semantic/evidence/entity、進階搜尋、Tag Writeback、PostgreSQL Knowledge Graph、Graph/Atlas/Review UI、完整 Watchdog/刪除/對帳、最終品質/效能/安全驗收 | 既有 04/05/09/10/11/12 功能目標與完整生命週期驗收；未達/未測項如實列出，不以 scope 合併代替驗收 |

### 1.1 Scope migration

| 舊階段 | 新階段 |
|---|---|
| P2 AI | P2 基礎 Provider/AI/visual/text；P3 進階 region/mixed DAG、ACG、融合及安全寫回 |
| P3 Integrity | P1 安全 gate 與儲存查證；P2 基本可用性/生命週期 guard；P3 完整 watchdog |
| P4 Search | P2 exact search；P3 進階混合/region/enriched/search 優化（ANN 依量測） |
| P5 Graph | P3 Graph 與 evidence |
| P6 Frontend | P2 可用基本 UI；P3 Graph、Atlas、Entity/Review 與進階管理 |

### 1.2 One phase, one delivery branch

- 預設每 Phase **只開一個正式 feature branch**，例如 `feat/p2-semantic-booru`、`feat/p3-intelligence-graph`。`dev` 為 integration，`main` 保留已審查的發布基準（目前為 Alpha，非正式穩定版）。B4/B5 已有的工作及分支不重寫；剩餘 P1 可整合成一個候選交付，保留可追溯 commit。
- 一份完整 Prompt 授權該 Phase 的已定義工作；Lead Agent 自行規劃依賴、整合順序及測試，無須每個 module 完成後詢問是否開始下一個。遇到真正的需求衝突、不可逆操作、未授權外送或必要安全門檻，先阻擋該操作；其他獨立工作繼續。
- Agent 可並行完整實作 cohesive module group；Lead 統一共用 contracts、migration 編號與 integration branch。不可讓多個 Agent 同時修改同一工作樹的共用檔案。使用隔離 worktree、detached HEAD/臨時 local ref 或必要時短期 local branch，Lead 整合；不要求一 Agent 一正式 branch，不需要逐個 merge dev。
- **集中驗收：** 先核對 baseline，隨開發撰寫 tests，對關鍵契約、build/type/format、migration、安全 gate 及外部 API 做必要的 focused checks。整組功能整合後再集中跑全套 unit/race/integration/E2E/acceptance、security review 及實際故障驗收。避免每個小 commit/agent 重複跑完整套件；修正後按影響範圍重測，最終候選必須具有適用的最終 HEAD 證據。不可把未執行的 test 當通過。
- 每 Phase 一次整體 review packet、一次合併批准；未授權不 push/merge、修改 production、安裝全域工具或 destructive cleanup。Git 整合不等於部署升級。若使用者授權 P2/P3 一起交付，可共用一個 `feat/semantic-booru` 正式分支，P2/P3 只作內部功能及驗收分組，不必中途 merge 或等批准。若存在較適合的較小分支，可因實際衝突或可回復性需要採用，但不是強制交付門檻。

### 1.3 Parallel work packages (not branches)

P2：Lead 固定最小 provider/profile、asset/revision、Job、REST/OpenAPI、權限與安全資料契約。AI Provider、AI Processing、Search、Frontend、Integrity/QA 可同期開發；UI 可用契約 mock，不等待全部 AI 完成。完整 UI 技術方向見 09，visual/text exact retrieval 先行。Region/mixed 的遠端 transport/capability 契約在 P2 驗證；P3 完整實際工作流、相容空間與品質。

P3：進階 AI/ACG、semantic/evidence/entity、Graph/Query、Frontend/Review/Atlas、Watchdog/Integrity、QA/benchmark 同期開發，依真實契約依賴整合；tag writeback 必須先證明不覆蓋人工編輯且無未授權 mutation。P2/P3 都不把每個 AI 功能硬拆成容器。保留所有已確認功能與外部 Provider 相容需求。

## 2. Repository Layout (current convention and targets)

```text
booeluo/
├── cmd/                        # role-specific binaries and one-shot tools
├── internal/core/              # shared contracts, configuration, lifecycle
├── internal/infrastructure/    # postgres/migrations, natsjs, storage adapters
├── internal/modules/           # cohesive feature modules
├── internal/runtime/           # shared worker, health and recovery runtime
├── api/openapi.yaml
├── deploy/                     # Compose, PostgreSQL, Moebooru and optional services
├── configs/
├── tests/                      # isolated acceptance and contract tests
├── testdata/
├── docs/
└── web/                       # P2 target; path confirmed during implementation
```

以實際 `dev` 為準，不另建自製 Supervisor、重複 Scheduler/Broker、空目錄或大型 framework。新增依賴必須有實際用途。S3、Caddy public deployment、Kubernetes、HA、Helm、專用 Graph DB 均非現階段必要交付。

## 3. Testing Strategy

| 類別 | 重要案例 |
|---|---|
| Process Lifecycle | 獨立 PID、Worker Crash、Exit Code、重啟 Backoff、SIGTERM、無 Zombie |
| Queue Reliability | 重複訊息、ACK 遺失、PubAck 後 Crash、JetStream 中斷、MaxDeliver 後 DB 修復 |
| DB Consistency | Unique Key、Lease Expiry/Fencing、Outbox 同交易、DAG 排程競態 |
| Upload | Streaming、超大檔拒絕、損壞/偽裝非圖、Staging 滿、API 重試、Booru 逾時查證 |
| Upload Security (11) | 完整 malware scan、fail-closed、受限解碼、TOCTOU、防 bypass、轉換後安全及 safe preview |
| AI Provider | Mock deterministic result、Timeout、429/5xx、無效 JSON/Vector、版本切換、TLS CA/mTLS |
| Watchdog | 檔案遺失、Hash 變更、真刪除、權限 403/404、Volume 失聯、全量消失、圖片恢復 |
| Delete Race | Embedding/Graph Worker 在刪除後完成，不可復活節點或留下活躍索引 |
| Graph | Top-K 去除自身、Model Space 隔離、Alias 衝突、證據、BFS 上限、重建保留人工邊 |
| API / UI | HTTP 202、SSE 重連、權限、Pagination、狀態不誤導、縮圖授權 |
| Backup / Restore | 一致的 Booru 原圖+DB、Processing DB、受保護暫存與必要 broker/config/secret recovery；隔離 restore、hash/綁定/工作恢復驗證 |

Unit tests 使用 Mock Provider；Integration tests 在隔離 Compose 環境執行。使用 Go race detector 檢查程序內並行，並以故障注入測試真正跨程序競態；race detector 不能證明跨 Process 的業務一致性。任何壓測或刪除測試只用測試收藏，不操作真實個人圖庫。

## 4. Multi-process Research / Benchmark

比較公平的工作量，而非刻意把 I/O 工作切成許多 Process。建議：

| Configuration | 研究目的 |
|---|---|
| Single process / sequential | 基準吞吐量與延遲 |
| Single process + goroutine pool | 比較 Go 原生 concurrency |
| Multi-process (2/4/8 workers) | 程序隔離、平行能力、資源成本 |
| Multi-process + bounded queues | Backpressure、穩定性 |
| Exact / HNSW candidate search | 檢索品質與效率 |

固定資料、模型/Profile、硬體、AI Endpoint 全域並行額度與 CPU 限制；分別測 Mock、純 CPU 操作、真實 AI HTTP。計錄 images/min、P50/P95 duration、CPU/RSS、GPU utilization（可測時）、queue lag、crash recovery time、IPC/Broker overhead、ANN Recall@K 與錯誤率。測量重複跑並揭露樣本量，避免把遠端模型變快誤判為 Go Multi-process 加速。

## 5. Risks & Mitigations

| 風險 | 對策 |
|---|---|
| Moebooru API 或 Docker 部署與預期不符 | 先 Spike；固定版本；Adapter 隔離；不盲目修改 Rails |
| Broker/DB 雙寫不一致 | Transactional Outbox、Lease、冪等與定期對帳 |
| 使用者刪除與 Volume 故障混淆 | 多來源證據、Health Gate、Tombstone、Mass Deletion Protection |
| AI 誤辨識或關係偏差 | 來源證據、候選實體、人工修正、可重建、Profile 分離 |
| 2048/4096 維向量索引限制 | Exact baseline；halfvec 或經驗證的 MRL；Recall 測試 |
| 模型服務不相容／GPU 不足 | HTTP Adapter、Mock、遠端可選、本機小模型評估 |
| Staging 或 Queue 無限增加 | Quota、Retention、Backpressure、Alert、回收策略 |
| 收藏遺失 | 原圖與 Metadata 的離機備份及 Restore Drill；Watchdog 不代替備份 |
| Scope Creep | 先安全儲存；P2 UI/AI/Search 同期整合，不提前 S3/Kubernetes/HA |

## 6. Current Next Actions

最近核對的 `dev`: `486b7232`（B3 merge）。不是對目前 HEAD 的保證，執行前重新核對。B1–B3 已合併；B4/B5 按已交付的合併 Prompt 進行，不要求中途人工批准。確認 11 的 malware scanner/decoder/no-bypass gate 已完成或在同一 P1 候選補齊；它是後續新增的明確安全要求，不得因 B3 已合併而默認通過。未能補齊則 P1 仍未完整結案，不新增正式對外上傳或 AI 流量。

完成 P1 一次整體驗收：Metadata snapshot/refresh、真實儲存 fault matrix、保留 staging、資料庫/volume/secret privilege、外部拓撲（依環境）、一致備份還原、舊部署 adoption/migrations/NATS 升級演練、11 安全驗收。既有 production stack 不自動升級。

P1 結案後給 Claude 一份 P2 Prompt，預設一個正式分支；P2 完成再以同樣模式交付 P3。保留 04/12 的測試模型候選與外送限制、09 的完整 UI scope、03 的安全對帳、05 的 Graph/向量設計，必要的局部實作依賴不再成為人工停等點。此次僅更新設計 Knowledge，未執行程式、測試或部署。

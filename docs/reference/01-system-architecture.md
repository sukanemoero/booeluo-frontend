# 01 — System Architecture

> v0.1 · 2026-12-05 · Proposed architecture

## 1. 邏輯架構與責任邊界

```mermaid
flowchart TD
    UI[Custom UI] -->|HTTPS: upload, jobs, search, graph| API[Processing API]
    API -->|stream image| STG[(Persistent Staging)]
    API -->|jobs + outbox transaction| PDB[(Processing DB / pgvector)]
    PDB --> OUT[Outbox Publisher]
    OUT --> JS[(NATS JetStream)]
    JS --> ING[Ingestion Worker]
    STG --> ING
    ING -->|upload / post API| B[Moebooru]
    B --> BD[(Booru PostgreSQL)]
    B --> VOL[(Image Volume)]
    ING -->|Post ready + outbox| PDB
    JS --> EMB[Embedding Workers]
    JS --> REC[Recognition Workers]
    JS --> META[Metadata Workers]
    EMB --> AI[Embedding Endpoint]
    REC --> VLM[Vision / Tagging Endpoint]
    B -. authorized image reads .-> EMB
    B -. authorized image reads .-> REC
    B -. metadata reads .-> META
    EMB --> PDB
    REC --> PDB
    META --> PDB
    JS --> GRAPH[Similarity / Entity / Graph Workers]
    GRAPH --> PDB
    B --> WATCH[Watchdog / Reconciler]
    VOL -. read-only health / existence .-> WATCH
    WATCH --> PDB
    API -->|read views| PDB
    API -->|authorized post / image access| B
```

Supervisor 在圖外管理各 Go Process 的生命週期，不是所有資料的必經轉發點。Queue 只承載控制訊息，圖片經 Staging、Booru HTTP 或只讀 Storage Adapter 傳輸。

| Component | 擁有的資料與行為 | 不負責 |
|---|---|---|
| Moebooru | Post、原始 Tag、來源、圖片管理與寫入 | AI graph、任務調度 |
| Image Volume | Moebooru 管理的實體圖片 | 任務狀態、向量 |
| Processing API | 對外認證、上傳、控制與查詢 | 在請求內完成長時間推論 |
| Processing DB | Jobs、認知、向量、圖譜、完整性紀錄 | 原圖及 Booru 原始 Schema |
| JetStream | Job 與 Event 傳遞及重新派送 | 永久業務狀態與大型圖片 |
| Supervisor | 子程序啟停、健康與重啟 | Booru 儲存規則 |
| Watchdog | 觀察、核對、提出異常或同步工作 | 自行刪除原圖 |
| AI Providers | 模型推論 | Job 與圖譜狀態 |

## 2. 主動與被動流程

### 2.1 Frontend 主動上傳（基準方案）

1. Processing API 驗證權限、檔案上限、格式，串流至持久化 Staging；完成寫入後計算或確認內容 SHA-256。
2. 以 PostgreSQL Transaction 建立 Upload Job 與 Outbox 記錄，回傳 HTTP 202 與 Job ID。若 DB 寫入失敗，不承諾已受理；保留暫存待回收。
3. Outbox Publisher 將小型任務訊息發布到 JetStream，取得 PubAck 後記錄投遞結果。
4. Ingestion Worker 讀取 Staging，呼叫 Moebooru 上傳 API；確認 Post 已建立並可讀取後，保存對應 Post ID 與內容 Revision。
5. 透過同一交易建立後續工作與 Outbox 記錄；Embedding、Recognition、Metadata 依 DAG 並行。
6. Similarity、Entity Resolution、Graph Builder 讀取已持久化的成果，建立可查詢的 Graph Revision。
7. Staging 只有在 Booru 已可靠接管圖片、結果已記錄且政策允許時才能清理。上傳成功但 AI 失敗時，原圖不受影響。

若 MVP 希望先省去非同步上傳，可在 API 串流至 Moebooru 成功後才建立 AI Job，但要明確調整 HTTP 語意；長期目標保留 Staging + Ingestion Worker 方案。不要將圖片 Binary 或 Base64 存入 JetStream。

### 2.2 直接從 Booru 操作

使用者仍可直接透過原有 Booru 介面收藏或刪除圖片。Watchdog 輪詢或使用經驗證的變更來源，將觀察結果交給 Reconciliation Pipeline。與主動上傳共用相同的 Asset Key、Revision 與 Idempotency Key，避免重複分析。Webhook、CDC、增量 Cursor 等能力須依 Moebooru 實際版本驗證，不能假設原生支援。

## 3. 服務拓撲（單機起步）

```text
Docker Compose
├── processing            # Go supervisor + API + independent child processes
├── nats                  # JetStream persistent storage
├── postgres              # two databases, separate roles
│   ├── moebooru
│   └── imagegraph        # pgvector
├── moebooru              # integrate after mock pipeline
├── memcached             # according to pinned Moebooru requirements
├── frontend              # later
└── volumes
    ├── images            # Booru-owned
    ├── staging           # Processing-owned; durable across container restarts
    ├── postgres-data
    └── jetstream-data
```

AI Endpoint 可在 Compose Network、本機 GPU 或遠端主機上，不要求在 Processing Container 中載入模型。第一階段 Compose 只需 PostgreSQL、NATS 與 Processing；使用本地測試圖片和 Mock Provider。

Booru 與 Processing 使用同一 PostgreSQL Instance 是部署簡化方案，不要求永遠共用。使用獨立 DB、DB Role、Migration 與 Backup Policy；跨 DB 不建立 Foreign Key。

## 4. Security 與可靠性邊界

- Frontend 只連 HTTP API，不提供 NATS 或 DB Credentials；Broker、DB 不對公網暴露。
- API 與內部服務可經反向代理；AI Endpoint 預設驗證憑證和主機名。Worker 權限按職責限制；一般 AI Worker 只讀原圖。
- PostgreSQL 是 Processing 任務與圖譜狀態的權威來源，JetStream 是傳遞層。Outbox 防止 DB Commit 與 Publish 之間的任務遺漏。
- 單機 Docker Volume 與單副本 JetStream 並非 HA；需要離機備份及 restore test。原圖與人工整理的資料優先於可重建的 Embedding。
- 不把私人的收藏自動送給外部 AI Provider；啟用遠端 Provider 時需明確確認資料傳輸政策。

## 5. 參考與待驗證

- Moebooru: https://github.com/moebooru/moebooru
- NATS JetStream: https://docs.nats.io/nats-concepts/jetstream
- Go Process Management: https://pkg.go.dev/os/exec
- PostgreSQL / pgvector: https://github.com/pgvector/pgvector

上述為設計架構，不是已啟動服務或已測試的 Compose。Moebooru 的 Dockerfile、儲存路徑與相依版本需在整合階段固定。

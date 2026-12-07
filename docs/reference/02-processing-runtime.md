# 02 — Multi-process Runtime & Messaging

> v0.1 · 2026-12-05 · Processing MVP technical design

## 1. Go Process Model

單一 Binary 提供不同 Execution Mode，由 Supervisor 使用 `os/exec` 啟動長期運行的子程序。不是每張圖片建立一個 Process，也不是只把每個 Goroutine 稱為 Process。

```text
imagegraph serve
├── imagegraph api
├── imagegraph scheduler
├── imagegraph outbox-publisher
├── imagegraph watchdog
├── imagegraph worker ingestion       x N
├── imagegraph worker metadata        x N
├── imagegraph worker embedding       x N
├── imagegraph worker recognition     x N
├── imagegraph worker similarity      x N
├── imagegraph worker entity          x N
├── imagegraph worker graph           x N
└── imagegraph worker reconciliation  x N
```

MVP 可只啟動 API、Scheduler、Outbox Publisher 與 Mock Workers；其他角色按 Phase 啟用。預設每個主要 Worker 先 1 個 Process，依 Benchmark 調整，不能把 CPU Core 數直接等同 Worker 數。AI Endpoint 的並行上限必須跨 Process 生效；本機 GPU 不應因每個 Worker 重複載入大型模型而耗盡 VRAM。

Supervisor 管理 PID、Restart Backoff、Exit Code、Heartbeat、Readiness、Graceful Shutdown 與 Wait/Reap。SIGTERM 時停止接收新工作、等待有限時間、釋放或讓 Lease 到期，再停止 Process。Docker 可使用 init/reaping 輔助。各程序內使用 Goroutine/Channel 處理 I/O、Heartbeat 與受限的並行工作。

## 2. IPC 與 Broker

主要 IPC 使用 NATS JetStream；不另外實作自製可靠 Socket Queue。Unix Domain Socket 可在之後用於同主機管理命令，非必要。圖片透過 Staging / Booru / Volume 讀取，不經 Broker 傳輸。

| Stream | Subjects | 保留策略（提案） |
|---|---|---|
| IMAGEGRAPH_JOBS | `imagegraph.jobs.*` | WorkQueuePolicy，按工作類型設互不重疊的 Durable Pull Consumer；同型 Worker 共享 Consumer |
| IMAGEGRAPH_EVENTS | `imagegraph.events.>` | LimitsPolicy，有界 MaxAge / MaxBytes；允許多個獨立訂閱者及短期重播 |

每個 Job 類型：`ingestion`、`metadata`、`embedding`、`recognition`、`similarity`、`entity`、`graph`、`reconciliation`。事件：`post.created`、`post.updated`、`post.deleted`、`file.missing`、`file.corrupted`、`storage.unavailable`、`job.started`、`job.progress`、`job.completed`、`job.failed` 等。

```json
{
  "schema_version": 1,
  "message_id": "job-uuid:dispatch-1",
  "job_id": "job-uuid",
  "asset_id": "asset-uuid",
  "revision": 3,
  "step": "embedding",
  "profile_id": "embedding-default-v1",
  "trace_id": "trace-uuid"
}
```

訊息不包含 API Key、任意使用者 URL、完整圖片或大型 Embedding。Worker 由 DB 取得已驗證的任務及 Provider Profile。訊息格式是初版契約，不是已實作 Schema。

## 3. Scheduler 與 DAG

```mermaid
flowchart LR
    I[Ingestion / Asset ready] --> M[Metadata]
    I --> E[Embedding]
    I --> R[Recognition]
    E --> S[Similarity]
    M --> N[Entity resolution]
    R --> N
    S --> G[Graph builder]
    N --> G
```

Scheduler 在 DB Transaction 中判斷各 Step 的依賴是否完成，對尚未建立的任務執行唯一鍵 Insert，並寫 Outbox。Worker 不需要彼此直接呼叫。Embedding/Recognition 可以各自成功、失敗或重跑；Graph 必須明確標註完整或部分結果，不能把尚未完成的 Step 當成功。MVP 可先採固定 DAG，不需通用工作流程語言。

狀態：`queued → running → succeeded`；暫時錯誤進入 `retry_wait → queued`；永久錯誤進入 `failed`；另有 `cancel_requested / canceled`、`superseded`（內容版本過期）。父 Job 的狀態由子 Step 彙總，原圖 `stored` 與 AI `ready` 分開。

## 4. 可靠性與一致性

JetStream 採 at-least-once 業務處理假設。Explicit ACK；有界 Fetch Batch / MaxAckPending；依實際延遲設定 AckWait、BackOff、MaxDeliver。長任務持續更新 DB Lease，必要時向 Broker 發送 InProgress。ACK 必須發生在 DB 成果與終態成功提交之後。

**Idempotency Key**：`booru_instance + post_id + content_revision + step + profile_version + pipeline_version`；尚未取得 Post ID 的 Ingestion 使用 Upload ID / Request Idempotency Key。DB 唯一索引是最終保護。不要只依賴 NATS message deduplication window。

**Claim / Lease / Fencing**：Worker 原子 Claim Job，保存 `lease_until`、`worker_id` 與遞增 `attempt_token`；重新 Claim 時舊 Worker 的結果不得覆寫新結果。成果提交前再次檢查 Asset Revision、Lease Token 及刪除狀態。DB 時間作為 Lease 基準。

**Transactional Outbox**：Job/Result/Next Step 與 Outbox 同一 DB Transaction；Publisher 等待 JetStream PubAck 才標記已發布。若 PubAck 後、DB 更新前崩潰，重送同一 Message ID，消費端仍須冪等。避免 Broker 與 DB 雙寫後失去事件。

**失敗重試**：應用程式管理永久/暫時錯誤及 `next_attempt_at`；Broker Redelivery 處理程序崩潰或 ACK 遺失。若應用程式已持久化 retry_wait 並安排下一次派送，才 ACK 當前訊息；不要同時以 NAK 與新訊息建立兩份獨立的重試工作。MaxDeliver 到期或 Stream Retention 導致遺漏時，Scheduler/Reconciler 查 DB 中逾期未完成的 Job，明確告警、重新派送或進入人工重試。不要假設 JetStream 自動建立 DLQ；可自行保存 terminal failure 與發送 failure event。

Booru 上傳是外部副作用：若發送成功但回應逾時，先依可用的內容 Hash、Post ID 或上傳證據查證，再決定重試；無法確認時標記 `needs_reconciliation`，不得盲目上傳或以缺少回應判斷失敗。

## 5. Backpressure 與資源控制

- API 限制上傳檔案大小、像素數、同時上傳數及 Staging 容量；壓力過高回傳適當 429/503。
- 只按 Worker 可用容量 Pull 任務；限制 DB Connection Pool、HTTP In-flight Request 和 CPU 並行度。
- Provider 並行限制須全域協調（DB/調度器、共享租約或限制 Worker 數）；每程序 Semaphore 不足以限制全域。
- Retry 採 capped exponential backoff + jitter，尊重合理的 Retry-After；不可無限重試認證或 Schema 錯誤。
- Staging 清理依 Job 狀態與保留期限；監控總容量、未引用暫存及回收結果。

## 6. 應觀測的指標

Worker PID、健康狀態、Restart Count、Queue Pending、Redelivery Count、Oldest Job Age、Outbox Lag、Job Duration、Error Count、CPU/RSS、Provider Latency、Staging Capacity。Job ID 放於 Structured Logs/Trace，不作高基數 Prometheus Label。

## 7. 參考

- https://docs.nats.io/nats-concepts/jetstream/consumers
- https://docs.nats.io/nats-concepts/jetstream/streams
- https://pkg.go.dev/os/exec
- https://pkg.go.dev/os/signal

具體 Worker 數量、Lease 時間、Stream 保留上限與 Retry 參數均為待壓測的設定，未宣稱已達成 exactly-once 或高可用。

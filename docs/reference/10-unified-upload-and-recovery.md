# 10 — Unified Upload Center, Parallel Upload & Recovery

> v0.1 · 2026-12-06 · booeluo / ImageGraph · Supplemental Knowledge (P1 runtime / P6 UI)
> 文件性質：上傳產品需求、狀態與故障處理計畫，非已實作 API 或 migration。

## 0. Scope & decision status

Confirmed：單張與多張上傳合併在一個頁面，支援多檔同時上傳；頁面內設一個顯示各圖片縮圖與進度的框。非圖片或有病毒隱患的檔案必須拒絕，詳見 11。圖片收藏與 AI 處理分開，不能因 AI 失敗丟失已儲存圖片。

Target：逐檔故障隔離、持久受理、重試/對帳、全域面板、批次操作、下列狀態和 API。Candidate：前端並行數、批次 ID/metadata schema、folder/clipboard、斷點續傳協定。Open：實際上傳 API、限額、保留期限、Booru 重複回應與不明寫入查證能力。

本文件補充 01/02/03/06 的 durable upload；11 的安全閘門是必經依賴，08 的獨立角色與 Go runtime 優先於舊 Supervisor 描述。P1 驗收後端上傳/安全/故障恢復；P6 完成 UI，不必等到 P6 才驗證基本 API。

## 1. Single-page experience

```text
Upload Center
+---------------------------------------------------------+
| Drop images or folder / Select files / Paste            |
| Shared tags (optional) | Source (optional)              |
| AI analysis [on/off] | Bounded concurrent uploads       |
| Add files / Start                                       |
+---------------------------------------------------------+
| Upload Queue: 2 stored / 1 transferring / 1 rejected    |
| Filter: All | Active | Stored | Issues                  |
| [thumb] 001.png  Stored       AI: completed   View post |
| [thumb] 002.jpg  Stored       AI: retry_wait  Retry AI  |
| [icon ] 003.png  Transferring 63%              Cancel    |
| [icon ] 004.exe  Rejected: unsupported type   Details   |
| Pause | Resume | Retry failed | Clear completed         |
+---------------------------------------------------------+
```

示意，不是實際 UI。縮圖必須是通過 11 安全驗證後的安全預覽；未驗證、掃描中或拒絕項目只顯示占位圖、檔名與狀態，不直接解碼不可信原檔。單張只是同一佇列的一個項目，不做獨立 Single/Batch/Queue 頁面。歷史、錯誤與重複項目可在同頁篩選或展開。全域縮小面板與頁內列表共享相同 upload item state。

| Feature | Target behavior |
|---|---|
| Multi-select / drag and drop | 一次加入多張，傳輸期間繼續加入；單張同樣適用 |
| Folder / clipboard | 視瀏覽器支援，候選功能；資料夾內非圖片仍拒絕，不接受壓縮包 |
| Shared / individual metadata | 共用 Tag/Source 可選，個別覆寫；零標籤正常；確認覆寫範圍，不混用不同來源 |
| Parallel transfer | 有界並行，前端調整在伺服器配額之內；接收、掃描、Booru ingestion、AI 各有獨立限額 |
| Progress / preview | 檔名、大小、傳輸 bytes/%、安全狀態、Booru 儲存、AI 狀態、重試、已驗證縮圖 |
| Per-file operations | 移除尚未提交項目、取消、重試、查看 Post/錯誤；安全拒絕不可直接放行 |
| Batch operations | 暫停/恢復待傳輸、重試可重試項目、取消待執行、清除完成紀錄、選配匯出摘要 |
| History | 已受理項目透過後端重載；清除畫面不刪原圖或稽核紀錄 |

## 2. Identity and progress contracts

一批上傳是 UI/查詢分組，不是單一大交易。每張檔案獨立 Upload ID、idempotency key、受理、驗證、結果及 job。建議 Batch ID 可選，另含 owner/instance；相同檔案因不同使用者或目的地不得誤用別人的 Post/狀態。相同 key + 相同檔案和有效請求參數回傳原紀錄；相同 key + 不同內容/參數衝突。Idempotency scope 至少包含使用者/授權範圍與 Booru instance，不能只信前端宣稱的 hash。SHA-256 由伺服器對實際收到 bytes 計算；upload_sha256 與 stored_sha256 分開（Booru 可能轉換內容）。

| Dimension | Example state / meaning |
|---|---|
| Client transfer | `local_queued`, `transferring`, `paused`, `transfer_failed`, `transferred`；bytes 送完不代表後端受理 |
| Durable acceptance | `not_accepted`, `acceptance_unknown`, `staged`；staged 是持久化受理，不代表安全通過或 Booru 已存 |
| Security | `pending`, `scanning`, `validating`, `passed`, `blocked`, `rejected`；詳見 11 |
| Ingestion | `queued`, `running`, `retry_wait`, `needs_reconciliation`, `duplicate`, `failed`, `stored`, `canceled` |
| AI | `disabled`, `not_started`, `queued`, `running`, `retry_wait`, `partial`, `blocked`, `succeeded`, `failed`, `canceled`, `superseded` |

以上是邏輯欄位與狀態，需對接現有 job schema；不同維度不可用一個百分比或單一 success 覆蓋。只有取得實際傳輸 bytes 才顯示百分比。掃描、Booru、AI 若無真實進度，顯示階段/indeterminate；不可由 step 數推算精確 ETA。`stored` 應表示 Post 及原圖已可靠查證。duplicate 另列已存在，不計成新上傳成功；UI 只在有權限時提供既有 Post 連結。AI disabled 不視為失敗。

批次顯示總檔數、已受理、安全拒絕、待掃描、上傳中、已儲存、重複、待對帳、可重試失敗與 AI 例外；同一維度的合計需一致，不將 AI failure 重算為 ingestion failure。批次完成可為部分成功。

## 3. Runtime flow

```mermaid
flowchart TD
    UI[Browser upload queue] --> API[Go API - auth and limits]
    API --> STAGE[(Durable isolated staging)]
    STAGE --> DB[(PostgreSQL receipt, job and outbox)]
    DB --> OUT[Outbox publisher]
    OUT --> NATS[NATS JetStream]
    NATS --> SAFE[Security validation]
    SAFE -->|Rejected| FAIL[Record rejection]
    SAFE -->|Passed| ING[Ingestion worker]
    ING --> BOORU[Moebooru API]
    ING -->|Uncertain| RECON[Reconciliation]
    RECON -->|Verified| COMMIT[Record outcome]
    ING -->|Verified| COMMIT
    COMMIT --> DB
    DB --> COORD[Coordinator]
    COORD --> AI[AI DAG if enabled and stored]
    DB --> SSE[Job events and snapshots]
    SSE --> UI
```

- API 鑑權、限制大小/併發/容量、串流至非公開隔離 Staging，計算 hash；可在接收時做快速型別檢查與拒絕。完整檔案可靠寫入（含所需同步與原子發布）並有 DB receipt + job + outbox commit 才回 202。前期可同步掃描或持久化後非同步掃描；202 只表示 accepted for processing，絕非安全通過或 Booru 儲存成功。接收階段確定非法時回適當 4xx；非同步拒絕以持久事件呈現。
- 檔案系統與 DB 非單一原子交易：處理寫檔前後崩潰、DB commit 失敗、孤兒暫存、DB 引用檔案缺失與回收競態。不得宣稱未持久化為 accepted；孤兒只能由受控清理回收。Stage identity 及 hash/安全結果需綁定，禁止替換。
- Security gate 通過才有資格進入 Booru API；持久化結果與下一步 outbox 同交易。JetStream 只送 ID/引用，不傳原圖或 Base64。沿用 durable consumers、lease/fencing、ACK after commit、retry_wait 等原則。
- 已驗證 Booru 儲存、記錄 Post/asset revision 後立即依 plan 安排該圖 AI；不等整批。關閉 AI 仍正常保存。若正式保存檔案因 Booru 轉換與 upload bytes 不同，驗證存入內容及安全條件後才產生衍生檔。
- 暫存清理依 terminal state、確認 Booru 接管、對帳狀態與保留政策；尚未查明的外部副作用不能只因 timeout 就清除唯一暫存。儲存失聯時凍結破壞性操作。

## 4. Failure taxonomy and recovery

| Exception | Classification / handling |
|---|---|
| Client network interrupted / timeout | 暫停或退避，使用同一 idempotency key 查 receipt；未受理才重傳，未知時先查證 |
| Invalid file / malware / suspicious image | Security rejection；禁止進 Booru、禁止 AI、禁止同一 bytes 盲重試/手動 bypass |
| Scan unavailable / timeout / skipped | `blocked`，暫不放行；可在有界退避及恢復後重新掃描，不將 unknown 當 clean |
| 413 / unsupported format / corrupted | 逐檔拒絕，告知可修正原因；修正檔案視為新輸入 |
| Duplicate exact content | 核對 hash、Booru identity/權限與實際結果；以 existing Post/duplicate 狀態呈現，不默默改 Metadata；相似圖不是相同檔 |
| 401 / 403 | 暫停相關範圍，重新登入或修正權限；不無限重試 |
| 429 / temporary 5xx | 有界 backoff + jitter、合理 Retry-After；外部 mutation 仍先查證副作用 |
| DB unavailable | 不承諾新 receipt；保留/回收未受理 staging，已受理工作待恢復 |
| NATS unavailable | 已受理 job + outbox 保留；復原補送；容量不足時拒絕新受理 |
| Staging full / storage unavailable | Backpressure 暫停新受理；既有引用不因中斷而刪除 |
| Booru unavailable before mutation | 等待/有界重試，已受理暫存保留 |
| Booru timeout after sending upload | `needs_reconciliation`；查 Post/hash/可靠證據，不能判定失敗即再 POST |
| AI provider / Embedding / writeback failure | 圖片已儲存，獨立 retry/blocked/partial；不重新上傳、不刪原圖 |

初期 retry 參數例：2/4/8/16/32 秒為退避示意、含 jitter、上限與長期 outage policy，並非承諾值。外部 API 不明結果不可因 5xx 就無條件重送。Broker redelivery 處理 crash/ACK 遺失；應用已安排 durable retry 時 ACK 舊訊息，不同時 NAK + 新派送。重試上限到期提供明確可追查狀態，避免永久卡住或無界重試。

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Receiving
    Receiving --> Staged: durable acceptance
    Receiving --> TransferFailed
    TransferFailed --> Receiving: check receipt first
    Receiving --> AcceptanceUnknown: response lost
    AcceptanceUnknown --> Staged: receipt found
    AcceptanceUnknown --> Receiving: safely not accepted
    Staged --> SecurityCheck
    SecurityCheck --> Rejected: unsafe or unsupported
    SecurityCheck --> Blocked: scan inconclusive
    Blocked --> SecurityCheck: service restored
    SecurityCheck --> Ingesting: passed
    Ingesting --> Duplicate: verified existing post
    Ingesting --> RetryWait: safe retry
    RetryWait --> Ingesting
    Ingesting --> Failed: permanent
    Ingesting --> Reconciling: ambiguous side effect
    Reconciling --> Stored: verified success
    Reconciling --> RetryWait: verified safe to retry
    Ingesting --> Stored: verified success
    Stored --> [*]
    Duplicate --> [*]
    Rejected --> [*]
    Failed --> [*]
```

此圖僅 ingestion/security 狀態概念；AI 是另一狀態維度。Cancel 另有 intent/確認流程，不能把 in-flight 外部寫入直接標成 canceled。對帳未知時保留 unresolved，管理者依證據處理；不能只憑缺少回應判定不存在。

## 5. Cancellation, duplicate and ambiguous mutation

Pause All 初期停止派送新的前端檔案；是否中斷正在傳輸者依明確操作，不假定能暫停伺服器已受理任務。取消未提交檔案移出佇列；已受理但尚未執行可記錄 cancel intent 並停止後續工作；若 Booru 已收到請求，先對帳。外部寫入成功後取消 AI 不等於刪除 Post；刪除必須走獨立、明確確認的 03 deletion intent。Clear Completed 只清除畫面。若重複圖片存在但使用者無權讀取，不透露受限 Post 的 ID/內容。

DB unique constraints、idempotency ledger、worker lease/fencing 只能保護內部業務提交，不能保證外部 Booru exactly-once；須驗證其 pinned API duplicate/查詢/認證語意。未確定是否已保存時保持 needs_reconciliation，不盲目重傳、也不自動刪除可疑 Post。相同 hash 也不能證明上傳後 bytes 一定完全不變。

## 6. API / event concepts (proposed)

| Capability | Proposed endpoint / contract |
|---|---|
| One file acceptance | `POST /v1/uploads` + Idempotency-Key + optional batch_id；沿用既有路徑 |
| Receipt/status lookup | `GET /v1/uploads/{id}` 或授權的 idempotency lookup；timeout 查證需可在未取得 upload_id 時使用 |
| List | `GET /v1/uploads?batch_id=...`，有界分頁及 owner scope |
| Job events | 既有 `GET /v1/jobs/{id}/events` 或選配有界 batch events；SSE event_id + snapshot 恢復 |
| Retry/cancel | 使用既有 `/v1/jobs/{id}/retry`、`/cancel` 或專用 upload action，按階段與權限區分 |
| Thumbnail | 經授權且通過安全 gate 的 preview route；非公開 staging URL 不可暴露 |

202 response 示例：

```json
{
  "upload_id": "upload-uuid",
  "job_id": "job-uuid",
  "batch_id": "batch-uuid",
  "acceptance_state": "staged",
  "security_state": "pending",
  "image_stored": false,
  "status_url": "/v1/jobs/job-uuid",
  "events_url": "/v1/jobs/job-uuid/events"
}
```

欄位為設計草案，保留既有契約相容性。錯誤以 machine-readable code、safe message、trace_id、retryable/next action（若可確定）呈現；避免洩漏磁碟路徑、其他使用者 Post、惡意檔內容、秘密或內部堆疊。每個 SSE event 持久化、依序識別，重連用 Last-Event-ID，過期以 snapshot resync；client 重複事件去重，舊事件不可倒退已確認狀態。前端傳輸 bytes 與 backend durable events 分別取得。

## 7. Restart and resource handling

| Scenario | Expected recovery |
|---|---|
| SPA route change | 共享全域佇列繼續傳輸；避免元件卸載中止工作 |
| Browser refresh/close | 後端已受理工作可恢復；未完成傳輸的 File 物件可能需重新選取，不承諾背景上傳 |
| API/Worker crash | durable receipt/staging、lease recovery、outbox 補送；外部 side effect 先查證 |
| Service outage | 按 dependency health/backpressure；不把失聯視為刪除或永久失敗 |

限制每使用者、全域、staging/quarantine bytes、檔數、解碼與掃描 CPU/RAM、Booru 及 AI backend capacity。各 process semaphore 不等於全域限流。大量批次避免餓死新工作。Resumable upload 僅後續候選；若導入，分段資料同樣隔離、限制、完整組合後重新驗證，不能將分段掃描等同完整檔 clean。

## 8. Acceptance tests and blockers

- 100 張（其中含合法圖片、非圖片、損壞、重複、暫時失敗）的合成測試：逐檔狀態正確，未出錯者繼續，拒絕者無 Post/AI。
- 同 key 重試、不同內容衝突、timeout 後查 receipt、Booru 回應遺失、duplicate delivery、lease 過期、舊 worker 提交、outbox crash。
- Staging write/DB commit 之間 crash、NATS/DB/Booru/掃描服務中斷、磁碟滿、恢復、孤兒安全清理。
- 瀏覽器重新整理及路由切換、並行數、可繼續加入、單項與批次取消、無權限項目、SSE replay/retention。
- UI 分離 transfer/security/storage/AI、顯示安全縮圖或占位圖；AI 失敗不重新上傳、不刪原圖；Clear Completed 不刪圖。
- 尚未驗證實際 Moebooru 重複與不明寫入查證語意、staging durability、API schema、重試/並行配置與斷點續傳。不要宣稱 exactly-once 或已測試。

相關：01/02/03/06/08、`09-frontend-ui-and-navigation.md`、`11-upload-security-gateway.md`。不新增第二套 scheduler/queue，不開始實作直到明確要求。

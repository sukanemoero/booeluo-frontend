# 06 — Processing API, Monitoring & Future UI

> v0.1 · 2026-12-05 · Proposed API contract

## 1. API Goals

提供一個統一的 HTTP API，讓自製 UI 及測試工具不需要直接接觸 JetStream、PostgreSQL、Booru DB 或 AI Provider。MVP 先以 OpenAPI、curl、CLI 或簡單測試頁驗證，React UI 最後再做。

API path 使用 `/v1`；JSON 中的時間採 RFC 3339 UTC，錯誤以 machine-readable code、message、trace_id 表示，禁止回傳秘密或完整內部堆疊。Authentication/Authorization、分頁、限制查詢大小與輸入驗證均納入設計。

## 2. API Surface（草案，非已實作 Endpoint）

| Method | Path | 用途 |
|---|---|---|
| POST | `/v1/uploads` | multipart 或 stream 上傳；完成持久化後回傳 202 / job_id |
| GET | `/v1/jobs/{id}` | Workflow 與每個 Step 狀態 |
| GET | `/v1/jobs/{id}/events` | SSE，支援 Last-Event-ID 重連 |
| GET | `/v1/jobs` | 依狀態、時間、Asset 分頁查詢 |
| POST | `/v1/jobs` | 對已存在 Post 建立分析/重建任務 |
| POST | `/v1/jobs/{id}/retry` | 重試允許重試的失敗工作 |
| POST | `/v1/jobs/{id}/cancel` | 取消後續分析；不等於刪除已儲存原圖 |
| GET | `/v1/assets/{id}` | Booru Reference、可用性、分析狀態 |
| GET | `/v1/assets/{id}/similar` | 指定 Profile、K、最低相似度的相關圖片 |
| GET | `/v1/assets/{id}/entities` | AI/Metadata/人工認知及來源 |
| DELETE | `/v1/assets/{id}` | 經確認與授權的 Booru 刪除流程；記錄 intent |
| GET | `/v1/graph/{node_id}` | 有界 Subgraph，深度、Edge Type、門檻及 node/edge limit |
| GET | `/v1/graph/overview` | 受限全域概覽（後期 Cluster/Level of Detail） |
| GET | `/v1/graph/path` | 關聯路徑（後期） |
| POST | `/v1/search` | 文字/圖片語意搜尋（需相容 Provider） |
| GET | `/v1/workers` | PID、健康、角色、Restart Count、容量（管理者） |
| GET | `/v1/providers` | 非敏感 Profile 與能力資訊（管理者） |
| POST | `/v1/admin/reconcile` | 手動對帳，預設 dry-run |
| GET | `/v1/integrity/issues` | Missing / Corruption / Unknown / Deletion 異常 |
| GET | `/health/live` | 程序存活 |
| GET | `/health/ready` | 能否安全接收所支援的工作 |
| GET | `/metrics` | 內部 Prometheus Metrics |

MVP 優先 uploads/jobs/events/workers/health，Graph endpoints 待資料模型完成。Frontend 的完整 Gallery 操作可由 BFF 後續代理 Booru API，避免前端直接使用管理者憑證。

## 3. Upload Example

`POST /v1/uploads` 支援受控的 Idempotency-Key。回傳 202 前 Staging 已可靠寫入，且 DB Job + Outbox 已 Commit；Broker 暫時不可用仍可持久受理（前提是系統容量允許），由 Publisher 恢復後投遞。若上傳未持久化，不能宣稱已受理。

```json
{
  "job_id": "job-uuid",
  "upload_id": "upload-uuid",
  "state": "queued",
  "status_url": "/v1/jobs/job-uuid",
  "events_url": "/v1/jobs/job-uuid/events"
}
```

同一 Idempotency-Key 與相同內容重試應回傳既有 Job；相同 Key 對應不同內容則拒絕。Booru 已保存圖片但 AI 未完成時，Post ID 可提前呈現。

## 4. Job Status Example

```json
{
  "job_id": "job-uuid",
  "asset_id": "asset-uuid",
  "post_id": 1024,
  "asset_state": "active",
  "image_stored": true,
  "processing_state": "running",
  "steps": [
    {"name": "ingestion", "state": "succeeded", "attempt": 1},
    {"name": "metadata", "state": "succeeded", "attempt": 1},
    {"name": "embedding", "state": "running", "attempt": 1},
    {"name": "recognition", "state": "retry_wait", "attempt": 2},
    {"name": "graph", "state": "queued"}
  ]
}
```

進度應表示完成 Step 數、目前階段、可取得的批次進度。外部模型未回報 Token/推論百分比時，顯示不確定進度而非捏造 70% 等數字；不從 Step 數推算精確剩餘時間。

SSE 從持久化 `job_events` 重播必要事件，再切換 live stream；斷線可用 event_id 恢復。Event Retention 已過期時回傳重新同步訊號，要求 UI 先讀取 Job Snapshot。不要依賴瀏覽器一直在線或 JetStream Event 永久保留。

## 5. Graph API Example

```json
{
  "graph_revision": "graph-v1",
  "root_id": "image-1024",
  "nodes": [
    {"id": "image-1024", "type": "image", "asset_id": "asset-1", "label": "Post #1024", "thumbnail_url": "/v1/assets/asset-1/thumbnail"},
    {"id": "concept-1", "type": "style", "label": "Gothic"}
  ],
  "edges": [
    {"id": "edge-1", "source": "image-1024", "target": "concept-1", "type": "HAS_STYLE", "weight": 0.8, "source_type": "ai", "review_state": "unverified"}
  ],
  "truncated": false
}
```

上面是示例而非實際數據。Graph API 須有最大 node/edge 數、深度與逾時；檢查 Asset 與縮圖的讀取權限。Thumbnail route 可由 BFF 代理或映射至經授權的 Booru URL，屬待定設計。不要把 storage absolute path、內部 endpoint 或憑證暴露給瀏覽器。

## 6. Future UI Design

- Gallery：既有 Booru Post、Tag、來源、圖片可用性。
- Upload Center：多圖片上傳、Job Timeline、Retry、Cancel、錯誤原因。
- Graph View：Image 與 Entity 分類、縮圖、權重、Edge Type Filter、Similarity Threshold、1–2 hop 展開。
- Image Detail：相似圖片、AI Caption、Tag/Entity、Provenance、Model Profile、人工修正。
- Integrity Center：遺失/損壞/已刪除/待確認，手動 Reconcile 與批次刪除保護。
- Admin：Worker Process Health、Queue、Provider Profile、System Metrics。

React + TypeScript 為預定方向；Sigma.js/Graphology 或其他 WebGL 圖譜工具為候選，最終需比較圖譜規模、互動、縮圖渲染和效能。先以局部 Graph API 支援 Lazy Loading，後期再做全域星系圖及降維。

## 7. Security & Observability

API 需 AuthN/AuthZ、Upload Limit、Rate Limit、Request Timeout 與嚴格 CORS。若使用 Cookie Session，加入 CSRF 防護。任意 Provider URL 不可由普通使用者輸入。管理 API 與 Metrics 不公開；Secrets 不在回應或 Logs 中出現。

Liveness 不依賴外部服務是否正常；Readiness 按服務能力區分，Booru 或 AI 暫時失聯可讓讀取與既有 Job 狀態仍可用。監控 Queue Lag、Provider Latency、Job Error、Watchdog Issues、Storage Health、Outbox Lag 及 Worker Restarts。

所有 API 名稱、欄位與範例均為設計基準；應在開始實作時建立 OpenAPI Contract、Mock Test 並做版本控制。

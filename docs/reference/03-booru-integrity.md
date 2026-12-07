# 03 — Booru Integration, Storage & Integrity Watchdog

> v0.1 · 2026-12-05 · Integration proposal

## 1. Moebooru 的角色

選擇 Moebooru 作為收藏管理核心，主要考量 PostgreSQL Metadata、成熟的 Booru 管理邏輯，以及未來可逐步抽象化實體 Storage。不需要因 Processing 使用 Go 而改寫 Rails 應用。

初期由 Moebooru 管理其圖片目錄與 DB；Processing 使用 Booru API 及經授權的唯讀圖片存取。原圖、Sample、Preview 等路徑由 Booru 或其 Adapter 決定，不能由 Processing 假設 MD5 路徑一定成立。可評估 Moebooru 的 local_hierarchy 儲存模式，實際目錄與版本設定需固定並驗證。

原圖存放 Docker Volume；未來可導入 JuiceFS + S3、SeaweedFS Filer/FUSE，或經驗證的 Storage Adapter。S3 是後期儲存抽象，不是 MVP 阻礙。掛載前確認 Rename、Write Durability、權限、快取、Storage Outage 與備份行為；不能將 S3/FUSE 視為完全等價的 POSIX Filesystem。

## 2. Provider Interface（概念契約）

```go
type BooruProvider interface {
    Upload(ctx context.Context, req UploadRequest) (PostRef, error)
    GetPost(ctx context.Context, ref PostRef) (PostSnapshot, error)
    ListPosts(ctx context.Context, cursor Cursor) (PostPage, error)
    OpenOriginal(ctx context.Context, ref PostRef) (io.ReadCloser, error)
    DeletePost(ctx context.Context, ref PostRef) error
}
```

`UpdateTags`、搜尋、變更來源與完整性 Probe 視實際需求與 API 加入；介面及 DTO 需在 Moebooru spike 後確定。初期使用 Mock Adapter。不要承諾 Moebooru 提供可靠 Change Feed、Delete Event 或 API Idempotency；需實際測試權限及回傳碼。外部 Post ID 不跨 Booru Instance 全域唯一。

## 3. 儲存權責

| 資料 | Owner | 處理原則 |
|---|---|---|
| 正式圖片、原始 Tag、來源 | Booru | 唯一正式寫入者；Processing 透過 API 修改 |
| Upload Staging | Processing | 暫存、持久化、受理後可重試，終態再清理 |
| SHA-256 / Post snapshot | Processing | 根據 Booru 實際保存內容計算/記錄 |
| Embedding、AI Metadata、Graph | Processing DB | 獨立生命週期，模型及版本可追溯 |

Moebooru 可能處理 JPEG EXIF 或其他內容；實際上傳檔 Hash 與 Booru 所保存檔案 Hash 必須分開命名。若需求是 bit-for-bit 原圖保存，應先驗證 Moebooru 行為並另訂原始備份策略；不要自動將兩個 Hash 視為相同。

## 4. Watchdog 的核心需求

使用者主要擔心**圖片意外遺失或主動刪除**，而非只為觸發 AI。Watchdog 是獨立的 Integrity Controller，觀察 Booru API、Storage Health、圖片存在性/內容，以及 Processing 的預期狀態。

| Observation | 處理 |
|---|---|
| Post 存在，原圖可讀且版本一致 | ACTIVE |
| Post 存在，原圖確定缺失且 Storage 正常 | MISSING：告警、保留認知，預設不展示為可用圖片 |
| Post 存在，圖片 Hash 不符 | CHANGED_OR_CORRUPTED：核對是否正常替換；未確認前隔離，不覆蓋舊向量 |
| 明確刪除意圖且 Booru 已確認刪除 | DELETED：停用索引與相關邊，按政策清理 |
| Post 不可見或回 404，但權限/刪除語意不明 | UNKNOWN：不可直接硬刪 |
| Booru 正常但已確認刪除，仍有檔案 | ORPHANED：告警，不自動移除實體檔案 |
| 掛載中斷、API Timeout、403 或系統性錯誤 | UNAVAILABLE / UNKNOWN：凍結破壞性對帳 |
| 相同內容從備份恢復 | 驗證 Hash 後恢復 ACTIVE，重用同版本分析結果 |

「檔案遺失」與「使用者主動刪除」必須分開。若直接由 Booru 進行刪除，且 API 無法提供可靠證據，先標記待確認；不能憑一次缺檔或 List 結果推斷意圖。

## 5. Watchdog 運作方式

- Metadata Sync：以經驗證的 Cursor/分頁做增量對帳，定期完整掃描以補足缺口。Cursor 只在對帳進度持久化後前進；避免掃描中分頁變動造成漏查。
- Storage Health：先確認掛載/服務可用性與已知健康檔案，再檢查各原圖是否存在。避免單純使用目錄 File Watcher 當權威來源。
- Integrity Scan：依批次驗證內容 Hash、記錄 `last_seen_at`、`last_verified_at`、錯誤分類。頻率、I/O 限制與抽查策略可配置。
- Reconciliation Worker：Watchdog 建立具冪等鍵的 Observation/Job 與 Outbox，再由 Worker 更新 Asset/Graph 狀態。Watchdog 預設只讀，不主動刪除原圖。

起步建議：Metadata 約 30–60 秒輪詢、Storage Health 約 1–5 分鐘、完整性每日分批；皆為暫定參數，須依收藏量調整。

## 6. 主動刪除流程與安全閥

自製 UI → Processing API 記錄 `deletion_intent` → 停止或隔離同 Asset 的待執行分析 → 呼叫 Booru Delete → 經 API 或其他可靠證據確認 → DB Transaction 更新 lifecycle generation 與 Tombstone → 停用向量檢索及圖譜 → 政策允許才清理衍生資料。失敗時保存意圖與錯誤，不假定已刪。

刪除保護：Grace Period、多次觀察、全量消失/大量刪除保護、Storage Health Gate、Audit Log、管理者人工 Reconcile。確認主動刪除後預設不保留可瀏覽的認知；永久刪除可清除 Embedding、Caption、觀察資料與自動邊，僅保留必要且最少的稽核資訊；具體保留期限待使用者選擇。共有 Entity 不能因刪除一張圖片而全部刪除。

在飛行中的 Embedding Worker 可能於刪除後回傳結果；提交時必須檢查 Asset Revision 與生命週期，避免重新建立已刪除節點。舊的 Job 進入 superseded/canceled。

## 7. 待驗證清單（Booru spike）

| 項目 | 驗收 |
|---|---|
| 版本與容器 | 固定 Git Commit、依賴、Dockerfile 與實際 DB 設定 |
| Upload | 認證、格式、Hash、重複回應、失敗後查證 |
| Read | Post ID、原圖 URL、相對路徑、權限與內容 Hash |
| Change | 增量/完整分頁、Tag 更新、圖片替換、刪除語意 |
| Storage | 正式目錄、原圖是否轉換、Volume 權限、斷線行為 |
| Backup | 原圖、Booru DB、Processing DB 各自恢復並重新對帳 |

參考： https://github.com/moebooru/moebooru 。目前沒有對實際部署做 API 或 Volume 故障測試。Watchdog 只能偵測、隔離、協助對帳；沒有獨立備份就不能保證救回原圖。

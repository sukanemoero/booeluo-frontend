# 11 — Upload Security Gateway & Untrusted Image Handling

> v0.1 · 2026-12-06 · booeluo / ImageGraph · Supplemental Knowledge (P1)
> 文件性質：強制安全需求及候選實作方案。非已部署安全服務或已通過安全稽核。

## 0. Confirmed requirement

使用者明確要求：上傳的不是圖片，或檔案具有病毒/惡意程式隱患，必須拒絕。安全檢查是 P1 Ingestion 的必要驗收條件，不是 P2 的 AI 內容分類，也不是 P6 的可選 UI 功能；AI 停用時仍須執行。

- Confirmed：只接受合法支援的圖片檔案，非圖片、惡意或具不可接受風險的檔案拒絕，不能靠改副檔名放行。
- Target：獨立安全閘門、fail-closed、隔離暫存、受控掃描與解碼、可稽核決策、禁止繞過、安全縮圖與資源限制。
- Candidate：ClamAV (`clamd` + `freshclam`)、Go 驗證器、受限隔離圖片解碼服務、具體格式/大小/像素/保留期限。
- Open：實際 scanner/decoder 版本、掃描結果分類與 stale 定義、Moebooru 原生上傳封鎖或共同閘門、Booru 轉換後檔案驗證。

本文件補充 01/03/04/06/07/08 與 10。舊文件允許原生 Booru 直接上傳的描述，須受本文件的安全閘門約束。保留原生 Booru 的合法瀏覽功能，不假定其所有 mutation 均可安全開放。外部 AI 的私人資料傳輸/內容政策見 04、12；病毒掃描與成人內容判斷是不同問題，不互相替代。

## 1. Threat model and policy

| Risk / input | Proposed handling |
|---|---|
| EXE、DLL、script、PDF、Office、ZIP/RAR/7z 等非圖片 | Reject；第一版不接受解壓縮或從文件抽圖作為上傳 |
| 偽裝副檔名或 MIME、格式矛盾 | 實際格式檢查與 parser 驗證，不信任瀏覽器/檔名；矛盾無法安全解釋則拒絕 |
| SVG、HTML 或可執行主動內容 | 初期不在 allowlist；不將其直接當安全圖片 |
| PNG/JPEG/WebP/GIF 等 raster image | 僅在掃描、結構與資源驗收通過後接受；具體格式支援需核對 decoder 和 Booru |
| 損壞、截斷、不合規結構、可疑 polyglot、附帶非允許內容 | Reject，或無法確認安全時 blocked；不能只因 magic bytes 合法就通過 |
| Antivirus detected / suspicious | Reject，安全事件；隔離後依受控保留/清除政策處理 |
| Scanner unavailable、timeout、partial、limit exceeded、結果無法辨識 | Blocked / pending scan，禁止放行；恢復後可重新完整掃描 |
| 過大尺寸、像素、影格或解壓資源 | Reject；限制解碼前及解碼中的實際資源 |
| EXIF、ICC、XMP、檔名、Metadata、圖片文字 | 全部視為不可信；限制大小、結構、解析權限，禁止當命令或路徑 |

使用 allowlist，不追求窮舉所有危險格式。檔案通過掃描不代表無任何惡意內容或漏洞，尤其未知威脅、parser bug 和誤判；不得標示「100% 無毒」。風險不明時 fail closed，避免只靠副檔名、magic bytes、hash 命中或 AI 判定。檔案修正後須重新提交與完整驗證；普通使用者及管理 UI 不提供強行放行按鈕。

## 2. Security pipeline

```mermaid
flowchart TD
    API[Authenticated upload API] --> LIMIT{Admission and byte limits}
    LIMIT -->|Reject| REJ[Reject and audit]
    LIMIT -->|Accept stream| STAGE[(Isolated staging - untrusted)]
    STAGE --> RECEIPT[Durable receipt, hash, job and outbox]
    RECEIPT --> TYPE{Actual image type and allowlist}
    TYPE -->|Unsupported| REJ
    TYPE -->|Supported candidate| SCAN[Local malware scan - complete bytes]
    SCAN -->|Detected or suspicious| REJ
    SCAN -->|Unknown or unavailable| BLOCK[Blocked - no egress]
    BLOCK -->|Bounded recheck| SCAN
    SCAN -->|Clean under policy| DECODE[Isolated bounded image validation]
    DECODE -->|Invalid or unsafe| REJ
    DECODE -->|Verified| PASS[Bind passed result to immutable staged content]
    PASS --> PREVIEW[Safe re-encoded thumbnail]
    PASS --> ING[Authorized Booru ingestion]
    ING --> STORED[Verify stored image and record revision]
    STORED --> AI[Optional AI after all relevant gates]
    REJ --> AUDIT[(Minimal security event)]
```

接收期間先做低成本 admission/byte/type 檢查，完整掃描及解碼可依效能同步或 durable asynchronous job。202 只表示隔離暫存與工作已可靠受理，未通過安全驗證不可進 Booru。確定非法或惡意檔案即 reject，而非正式上傳成功。Rejected 項目不建立正式 Post 或 AI 工作；禁止可公開讀取原始隔離檔、未驗證縮圖、外部 AI、外部防毒上傳。安全檢查完成後才允許安全衍生預覽；正式儲存結果亦須核對內容及生命週期。

## 3. Modular security architecture

```mermaid
flowchart LR
    CORE[Upload security core] --- CONTRACT[Versioned contracts]
    CONTRACT --- POLICY[Validated policy]
    POLICY --- GATE[Decision gate]
    GATE --- AUDIT[Audit and recovery]
    CORE --- AUTH[Authorization and admission]
    CORE --- LIMIT[Quota and resource limits]
    CONTRACT --- TYPE[Format signature and structure]
    CONTRACT --- SCAN[Malware scanner adapter]
    POLICY --- DECODE[Isolated decoder validator]
    POLICY --- UPDATE[Signature freshness and health]
    GATE --- ID[Immutable staged identity]
    GATE --- PREVIEW[Safe derivative generation]
    AUDIT --- QUAR[Quarantine and cleanup]
```

| Module | Responsibility |
|---|---|
| Admission | AuthN/AuthZ、CSRF/CORS（依 session）、request/file/batch/global limits、stream timeout |
| Staging | 非公開獨立儲存、random server filename、內容 hash、atomic finalization、容量與權限 |
| FormatValidator | Allowlist、actual signature、parser/decoder 結構、尾隨或不允許資料政策 |
| MalwareScanner | 能力明確的 scanner adapter，回傳 clean/detected/unknown/limit 等安全分類 |
| ImageValidator | bounded isolated decode、維度/像素/影格/metadata 限制；建立安全 preview 的契約 |
| SecurityPolicy | 版本化決策、fail closed、完整掃描與 engine/signature 健康、准入/拒絕原因 |
| Gate / Ingestion | 驗證結果與實際 bytes/identity 綁定；不允許任何其他上傳路徑繞過 |
| Audit / Cleanup | 持久狀態與原因、配額、隔離回收、事件與告警；不保存惡意內容於一般 logs |

Go 保有業務狀態、版本/lease、決策與 durable commits。ClamAV 或其他掃描器是計算依賴，不能自己建立 Post、提交 job 或改 Booru DB。是否將掃描/解碼拆成獨立 Go Worker role 或受控服務按隔離和壓測選擇；不增加第二套 broker。不要在對外 API process 內無限制執行不可信圖片解析。

## 4. Candidate scanner — self-hosted ClamAV

建議以自己管理的 `clamd` 掃描服務及 `freshclam` 特徵庫更新為候選，Go adapter 使用受控的 `INSTREAM` 或已驗證的本機介面。服務可與 Go 角色分開部署，無須 GPU、Python 或第三方掃描 API。避免暴露未受保護的 scanner 端口；Unix socket 權限或隔離的 internal network/受控安全傳輸依部署選擇。

正式選型前驗證：支援的版本、掃描完整性/最大串流長度、解壓與資源上限、錯誤與 limit exceeded 語意、逾時/斷線、更新健康、並行與記憶體。Upload size cap 不可大於 scanner 可完整處理的界限；若 scanner 略過、超限或僅部分掃描，不得把回應當 clean。即使 scanner 回傳 OK，仍需確認實際掃描覆蓋符合政策，並通過格式/隔離解碼驗證。若病毒庫過舊或健康不明，依設定暫停新放行並告警，不默默 fail open。掃描引擎、特徵庫與解碼器須有受控安全更新。

備選 scanner 需提供相同 security contract；此處不是要求 ClamAV 永遠不可替換。不得以 hash cache 代替必要的驗證；若後續評估重用掃描結果，需綁定完整 bytes、engine/signature、validator 與 policy versions、freshness、信任來源及未被修改的儲存身分。

## 5. Isolation, safe decoding and TOCTOU protection

- 隔離暫存不放在 webroot、不掛入原生 Booru 可讀取的 public volume；無執行權限、最小權限、依部署使用 nosuid/nodev/noexec 等輔助防護。原始檔名只作受限顯示 metadata，不用於 filesystem path 或 shell command。禁止 symlink/路徑穿越/任意 URL 抓取。
- 驗證尺寸在完整 decode 前進行並檢查乘法溢位；解碼全程限制記憶體、CPU、時間、像素、影格、metadata、暫存及輸出大小。使用隔離執行、最少檔案存取、無不必要網路、受限權限和更新的 parser；解碼器可能本身有漏洞，不能只靠 header 驗證。
- 禁止使用未驗證原檔產生 browser preview 或讓使用者直接點開隔離檔。頁面顯示占位圖；safe preview 在所有必要檢查通過後以受控 encoder 重新編碼、移除不需要的 EXIF/GPS/metadata，並核對結果。衍生檔不得暗中覆蓋 Booru 原圖。
- 使用 immutable staged object、server-computed hash、大小、generation、scan result id、policy/engine version 和 access controls 綁定 security result。Ingestion 讀取經核准的同一內容；避免 check-then-open path 被替換、symlink 或 writer race。若 bytes/generation 改變，重新驗證，不重用舊結果。單靠一次前置 hash 檢查不足以證明後續送出的 bytes 不變。
- Booru 若轉換 JPEG/其他內容，upload hash 與 stored hash 不一定相同。需測試 pinned API；若正式保存內容與核准輸入不同，對實際 stored revision 執行適當安全與完整性檢查，通過前禁止在自製 UI/AI 分支放行。若 Booru 原生媒體可能提前暴露轉換結果，須限制該路徑或驗證轉換流程的安全性；不能只在事後掃描假裝全程已攔截。
- 保留原圖的目標不等於必須保留不安全內容。Canonical 原圖是否允許重新編碼是另行產品決策；不能為了清除 metadata 默默改寫使用者收藏。

## 6. No bypass — native Booru and alternative entry points

安全閘門須涵蓋自製 UI、API、未來匯入、批次工具及其他可建立/替換圖片的入口。原生 Moebooru UI 仍保留瀏覽與授權管理功能，但原生 upload、API create、remote URL import、replacement 等若能跳過共同 gate，必須在正式啟用前限制或改走共同驗證路徑。不能只隱藏按鈕、靠前端 MIME 檢查或假設只有一種 HTTP route。

可行方向是將 Booru ingestion endpoint 置於受控內部邊界、限制創建/替換權限給授權 adapter，反向代理/服務端權限共同管制；實際方法需核對 pinned Moebooru 所有 relevant routes、roles 及其直接網路可達性。不假定 API 自帶安全攔截 hook；若暫時無法保證無繞過，該上傳入口保持禁用，不直接開放。備份恢復、既有未經驗證內容與直接檔案替換亦需風險評審及重新驗證政策；不能以 Watchdog 事後發現代替上傳前阻擋。

## 7. Status, UI and audit

| Security state / example code | UI / action |
|---|---|
| `pending`, `scanning`, `validating` | 占位圖；顯示安全檢查階段，不捏造百分比 |
| `passed` | 允許安全預覽；待 Booru 保存；不表示已完成上傳 |
| `rejected_unsupported_type` | 已拒絕：非支援圖片；不顯示原檔 |
| `rejected_invalid_image` | 已拒絕：圖片損壞/結構異常 |
| `rejected_resource_limit` | 已拒絕：大小/解析度/解碼資源超限 |
| `rejected_malware` / `rejected_suspicious` | 安全拒絕：禁止儲存，不提供 bypass/下載 |
| `blocked_scan_unavailable` / `blocked_scan_inconclusive` | 等待安全掃描恢復；可受控重查，未通過不得放行 |

安全事件建議記錄 upload_id、owner scope、instance、input digest（敏感度及保留期受控）、size、detected type、policy/engine/signature version、scan/validation outcome、安全分類、時間、trace_id 與必要嘗試資訊。一般使用者只看到安全摘要；不得顯示完整惡意 payload、內部路徑、其他使用者資料、秘密或 scanner stack。隔離檔不應長期堆積，建立明確 quota、最短必要保留期限、授權及受控回收；真正惡意檔案不提供 UI 開啟。保留時間與是否保存拒絕 bytes 是待決策，不自動清除正式收藏。

監控掃描健康、病毒庫新鮮度、queue lag、拒絕分類、timeout/limit、隔離容量與清理失敗；metrics 不放私人檔名/hash 或無界 upload IDs。掃描服務失聯時 Upload readiness 降級，不必因此讓已存圖片瀏覽或系統 liveness 一併失敗。

## 8. P1 acceptance gates

| Test | Expected outcome |
|---|---|
| 有效且允許的普通圖片 | 完整掃描及解碼通過，才建立 Post；AI 可停用 |
| 偽裝成圖片的非圖片、SVG/文件/壓縮檔 | 拒絕，不進 Booru/AI |
| 損壞/截斷/超大 header/影格/metadata/異常尾隨資料測試 | 拒絕或 blocked，資源有界，不崩潰 |
| Scanner test fixture / simulated detection | 安全拒絕、占位圖、無下游；使用官方無害測試檔或 mock，不使用真實惡意程式 |
| 掃描斷線、超限、過期/未知結果、restart | Fail closed；有界重試與稽核 |
| 掃描後 staged bytes 被替換、symlink、stale result | Gate 拒絕舊結果，不能進 Booru |
| 批次混入不安全項目 | 逐檔隔離，其他合法檔案繼續 |
| 原生 UI/API/import/replacement/直接路徑 | 實際驗證無未授權繞過；不能安全管制則不開放 |
| Preview/read/cleanup | 未通過不公開；權限隔離、容量限制、crash recovery、清理不傷已存原圖 |

驗收採 deterministic mocks、無害安全測試 fixtures、隔離測試環境、固定版本整合與故障注入。尚未選定 scanner 或 decoder、沒有實際 ClamAV/Moebooru 整合或 bypass 測試，也不能保證偵測所有未知威脅。具體 allowlist、大小/像素/影格限制、掃描期限/更新政策與 retention 需要實測定案。

## 9. References for implementation research

- OWASP File Upload Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
- ClamAV documentation: https://docs.clamav.net/ ; verify scanning, INSTREAM and signature update contracts for the chosen version.
- Go image package: https://pkg.go.dev/image ; verify decoder-specific behavior and resource limits.
- Pinned Moebooru source and actual deployment: https://github.com/moebooru/moebooru

以上為後續研究入口，未在本次文件整理執行新 live API、scanner 或 decoder tests。依 08 與 10 逐步實作；本文件本身不是 production security certification。

# 12 — Initial AI Testing & Self-hosted Deployment Profiles

> v0.1 · 2026-12-06 · booeluo / ImageGraph · Supplemental Knowledge (P2)
> 文件性質：測試選型、環境分離與驗收計畫。非正式 model lock-in 或已通過 live tests。
> 補充 04 AI Master Plan（v0.5 或 v0.6）；不重複其完整 AI 架構。

## 0. Decisions and candidates

| Item | Decision status |
|---|---|
| Test vision model | 使用者表示打算以 OpenRouter `qwen/qwen4-35b-a3b` 測試；為 initial baseline，不是 production 綁定 |
| External test data | Confirmed：使用者事先逐張審視、非成人且經授權的測試圖片；不得直接使用未審核私人收藏 |
| Production | Confirmed：日後正式私人圖庫採自架方向；具體硬體、Vision / Embedding 模型未定案 |
| Test embedding | Candidate：`google/gemini-embedding-2` on OpenRouter，建議 1536 維；使用者尚未明確批准選型 |
| Alternative embedding | Candidate：Voyage Multimodal 3.5；依實際可用性與輸入 API 驗證 |
| Self-hosted embedding | Candidate：Qwen3-VL-Embedding-2B；8B、同系列 reranker、DINOv3 視品質/資源需求比較 |
| Initial NSFW classifier | 暫不引入為開發測試的強制依賴；由人工審核測試集與外送政策處理 |
| Malware / upload validation | Mandatory：11 安全閘門獨立於 AI；成人內容分類器暫緩不等於省略病毒掃描 |

BYOP、遠端全圖/區域/文字/圖文 embedding 仍為架構要求，正式選擇自架不應刪除外部 Provider 功能。若 04 尚為 v0.5，本文件補充最新測試與部署決策；若已使用 v0.6，補充具體模型候選、驗收與測試配置即可。所有型號/API/價格隨時間可能變更，測試前重新核對，不把先前討論的價格或能力宣稱為永久規格。

## 1. Development vs production

```mermaid
flowchart TD
    CORE[Go AI modules and immutable profiles] --> REG[Provider registry]
    REG --> DEV[Development profile]
    REG --> PROD[Production profile]
    DEV --> GATE[Reviewed authorized test fixtures only]
    GATE --> OR[OpenRouter]
    OR --> QWEN[Qwen4 Vision candidate baseline]
    OR --> GEM[Gemini Embedding 2 candidate]
    PROD --> SELF[Self-hosted endpoints]
    SELF --> VISION[Vision model to select]
    SELF --> EMB[Qwen3-VL-Embedding candidate]
    DEV --> DB1[(Isolated test database and spaces)]
    PROD --> DB2[(Production database and spaces)]
```

此圖為兩種配置模式，不要求同一執行中的圖庫混用。初期開發可完全依外部 API，不需本機 GPU；Go 仍負責安全上傳、前處理、job runtime、驗證、commit。正式自架可使用同機或自己管理的私有 inference host（vLLM/Ollama/選配 Python/ONNX 等依模型支援）；不先固定 serving framework。正式圖庫預設禁止外送，包括 gateway fallback、telemetry 和 error logs 中的私人圖像/衍生資料。自架不等於所有內容均合法或允許處理，也不保證服務沒有外部 egress；驗證授權、存取控制與安全政策。

測試圖庫與正式圖庫使用獨立資料、credentials、DB/volume scope 與 vector spaces，避免誤掛載或檢索跨環境。切換 endpoint/model profile 不應要求重寫業務 DAG，但 adapter 契約、實際能力與向量相容性仍需驗收；新模型通常需要建立新向量空間並重新向量化。

## 2. External API test fixtures and privacy

- 使用者先逐張審核非成人測試圖片；僅採有合法使用與外送授權的資料。禁止將未檢查的私人圖庫送入遠端服務，不以 API moderation 當成圖片篩選工具。
- 建議 fixture manifest / SHA-256 allowlist，綁定已核准圖片版本、資料種類、用途、實際上游與授權狀態；修改或新增重新審核。此為執行設計候選，不是已存在工具。
- Query、candidate images、region crops、tiles、caption、OCR、tags 與其他衍生資料同樣受授權政策限制。多圖比較不得從正式收藏召回未審核圖片。未知狀態、未授權 upstream 或 provider fallback 不允許外送。
- OpenRouter 的 routing/provider selection、支援參數、資料使用/retention/政策需在測試時重新核對；建議固定可驗證的上游、禁 fallback、要求所需能力、依實際服務條款選擇 privacy controls，不符合條件則 blocked。API key 不等於資料授權。
- 測試 content refusal、403、429、timeout 等用 mock/safe fixtures，不需要實際傳送成人或疑似違法內容；內容拒絕不無限重試、不轉送其他服務以繞過政策。

## 3. Initial module-to-model mapping (proposed)

| Capability | Candidate baseline | Notes |
|---|---|---|
| Classification / routing | Qwen4 on OpenRouter | 受控 taxonomy、多維度/unknown、JSON Schema 能力 probe |
| General recognition / caption / open tags | Qwen4 | 零標籤、ACG 與一般圖片；保留 observation provenance |
| OCR / region detection | Qwen4 可測試 | 文字、box 座標/region accuracy 必須測，不假設足夠 |
| ACG tagging | Qwen4 open-vocabulary；WD Tagger optional comparison | 專用 tagger 與 VLM 的分數不等同 |
| Multi-image comparison | Qwen4 | 實際多圖輸入，分開同角色/同作品，允許 inconclusive |
| Visual / Region | Gemini Embedding 2 candidate | 真正圖片向量，不使用 caption 取代原圖 |
| Enriched | Gemini Embedding 2 candidate | 確認圖+文共同輸入，綁定 semantic snapshot |
| Text / query | Gemini Embedding 2 candidate | 驗證 query/document 及 cross-modal 相容性 |
| Reranker | 初期停用，待 retrieval baseline | 候選數、品質及成本量測後評估 |
| Scoring / fusion / normalization / writeback | Go domain modules | 不讓模型自述信心取代校準或直接改 Booru |

Qwen Vision 為 generative VLM，不將其 chat output 當 embedding。初期希望以兩個模型完成主要 pipeline 契約測試，不強制所有能力都必須由單一 VLM 或 embedding 提供。若 capability 不存在/不符合政策，明確 disabled/blocked；不可偷偷退化為 text-only。

Reasoning 建議起點：分類/caption/普通 tag/OCR 關閉或低強度；困難跨圖角色、作品與證據衝突比較再提高，實際支援參數及成本以所選上游 probe 確定。比較 reasoning on/off 的品質、延遲與費用，不假定推理越高必然越準。

## 4. Embedding strategy and self-hosted candidates

Gemini Embedding 2 為外部候選，先驗證 OpenRouter 真正接收圖片、局部圖片、圖文混合、純文字與 query/document 角色。建議 1536 維 + cosine + pgvector exact baseline，1536 為候選配置而不是已驗證回傳；只有實際支援才採用。之後一般 `vector` HNSW 是否適用依 pgvector 實際版本/維度查證。Voyage Multimodal 3.5 為比較候選，不是額外必裝 Provider。

自架候選 Qwen3-VL-Embedding-2B 優先評估；較大 8B、同系列 Reranker 或獨立視覺特徵模型（DINOv3 等）只有在召回率/品質/硬體資源足以支持時再加入。角色比對重視 region retrieval、跨畫師/服裝 hard negatives；通用多模態 embedding 高相似不等於身分匹配。若另加純視覺特徵分支，保存獨立 profile/space、metric 和來源，不混合原始相似分數。模型尺寸、推論記憶體、支援維度與授權在選型時重新核對官方 model card。

不同表示保持可追溯的 input_scope、region/semantic revision、profile、space_id、metric、normalization；同模型名稱或同維度不保證可混算。測試切換至 production self-hosted 建立新 profile/space、影子重建、驗證品質再切換；不覆寫可用舊向量，不以 2D Atlas 座標作相似度真值。

## 5. Testing gates and evaluation

| Stage | Acceptance |
|---|---|
| Provider contract | Auth/TLS、model list 與實際 vision、雙圖、JSON Schema、invalid output、rate limit、timeout、error classification、usage |
| Embedding contract | 真正 image/mixed/text、dimension、finite/nonzero、response index、query/document compatibility；不丟模態 |
| Safety / privacy | 人工審核 manifest、獨立測試圖庫、全部候選及衍生資料授權、upstream/fallback、private data deny；P1 安全閘門已驗收 |
| Recognition baseline | 無標籤 ACG、一般攝影/風景、分類與 caption、unknown、per-tag precision/recall、人工標註 |
| Character / work matching | 同角色跨畫師/服裝、外觀相似不同角色、同作品不同角色、未知/冷門、多角色/遮擋、作品證據不足 |
| Retrieval / representation | Recall@K、hard negatives、視覺/region/enriched 各別比較、跨模態查詢；固定 space exact baseline |
| Runtime | 持久 Job、有限 fan-out、429/backoff、AI 失敗仍存圖、retry/cancel、profile isolation、writeback policy |
| Cost / latency | 每步 request/token（含可取得 reasoning usage）、估算/實際費用、P50/P95、每圖吞吐、重試及 budget stops |

可用的初始測試範圍（建議值，不是已建立資料集）：無標籤 ACG 50 張、一般圖片 30 張、跨畫師同角色 50 組、跨服裝同角色 50 組、相似不同角色 50 組、同作品不同角色 30 組、未知/冷門 30 組、多角色 30 張。可重疊與依資源調整，但 benchmark 需明確記錄分布、資料切分與近重複 leakage；不以模型輸出當 ground truth，不誇大有限樣本的準確率。

Tag writeback 按 04 的獨立安全驗收，不在第一輪 API smoke test 自動修改正式 Booru Tag。優先驗證非私人 fixture 的模型/contract 及可解釋結果；待 API 競態、人工編輯保護、候選採用政策驗收才啟用。無實際 API usage 前不預設每圖 token 或成本。

## 6. References and outstanding work

- OpenRouter model candidate: https://openrouter.ai/qwen/qwen4-35b-a3b
- OpenRouter embeddings candidate: https://openrouter.ai/google/gemini-embedding-2
- OpenRouter API documentation: https://openrouter.ai/docs/ ; verify embeddings, structured outputs, reasoning, routing, policy and pricing at test time.
- Qwen multimodal embedding / reranker repository: https://github.com/QwenLM/Qwen3-VL-Embedding
- Gemini embedding API: https://ai.google.dev/gemini-api/docs/embeddings
- pgvector: https://github.com/pgvector/pgvector

以上沿用前面選型討論的研究入口，未於本次整理重新驗證模型清單、價格或實際 provider behavior。尚無 live API credentials/tests、實際 1536 維輸出、角色匹配品質、成本 benchmark 或正式自架硬體選擇。所有未經確認的模型搭配與數字為候選，不更改 04 的 BYOP 架構或 P0–P6 Roadmap。相關安全與 UI 文件：09/10/11。開始 implementation 需使用者明確要求。

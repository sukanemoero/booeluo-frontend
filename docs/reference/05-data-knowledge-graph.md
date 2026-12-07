# 05 — Processing Database, Embedding & Knowledge Graph

> v0.2 · 2026-12-06 · Data model proposal; external embedding profiles clarified

## 1. Data Ownership

Moebooru 的 PostgreSQL Database 是原始 Post、Tag、使用者及 Metadata 的權威來源。Processing 使用獨立 PostgreSQL Database 和 DB Role；儲存它對每張圖片的「認知」，不直接修改 Booru Schema，也不要求跨 DB 外鍵。即使 Booru 暫時失聯，Processing 的有效認知仍保留，但 UI 必須標明可用性。

## 2. Logical Schema（非正式 Migration）

| Table | 主要內容與約束 |
|---|---|
| `booru_instances` | 外部 Booru 的穩定 Instance ID、Adapter Type、非敏感配置引用 |
| `assets` | UUID、instance_id、external_post_id、current_revision、lifecycle_state、generation、last_seen_at；UNIQUE(instance_id, external_post_id) |
| `asset_revisions` | asset_id、revision、stored_sha256、booru_md5、upload_sha256（可選）、snapshot、last_verified_at；UNIQUE(asset_id, revision) |
| `provider_profiles` | Capability、model、model_revision、dimension、preprocessing/prompt revision、config fingerprint；不存密碼 |
| `embeddings` | asset_id、revision、profile_id、vector、dimension、created_at；UNIQUE(asset_id, revision, profile_id) |
| `observations` | subject node、來源種類、來源 ID、revision、raw/canonical value、可選 confidence、review state；保留互相衝突的觀察 |
| `nodes` | node_id、node_type（image / character / artist / work / style / concept）、identity、display_name、status；image node 對應 asset_id |
| `entity_aliases` | canonical node、alias、language、namespace、來源；避免跨作品同名角色誤合併 |
| `relationships` | from_node、to_node、relation_type、weight、graph/profile revision、status；依關聯語意唯一 |
| `relationship_evidence` | edge_id、observation/embedding reference、model/profile、created_at；一條邊可有多個證據 |
| `clusters` / `cluster_members` | cluster_run_id、node_id、label、algorithm、parameters；後期加入 |
| `jobs` / `job_steps` | workflow_id、step、idempotency key、revision、profile、state、attempt、lease、attempt_token、next_attempt_at |
| `job_events` | event_id、job_id、step、state、timestamp、safe error summary；支援 SSE 重連 |
| `outbox` | event_id、subject、payload、publish state、attempt、published_at |
| `integrity_records` / `deletion_intents` / `tombstones` | 異常證據、主動刪除意圖、已確認刪除及最少稽核資訊 |

先落地 assets/revisions、profiles、jobs、outbox、events、embeddings；Graph tables 於 Graph Phase 再正式遷移。Schema 欄位以此為基準，不代表已執行 DDL。

## 3. Graph Data Model

```mermaid
flowchart LR
    A[Image 1024] -->|VISUALLY_SIMILAR: 0.94| B[Image 831]
    A -->|DEPICTS: candidate| C[Character A]
    B -->|DEPICTS| C
    C -->|APPEARS_IN| W[Work A]
    A -->|HAS_STYLE: inferred| S[Gothic]
    B -->|HAS_STYLE: inferred| S
    A -->|CREATED_BY: sourced| R[Artist A]
    A -->|HAS_MOOD: inferred| M[Winter atmosphere]
```

這是模擬資料，不代表收藏中的實際圖片或已驗證模型結果。

| Edge type | 意義 | 依據 |
|---|---|---|
| `SIMILAR_VISUAL` / `SIMILAR_SEMANTIC` | 圖片向量近鄰 | 同一 Profile 下的 cosine similarity |
| `DEPICTS` / `HAS_FEATURE` | 描繪角色或物件、屬性 | Booru Tag、AI 或人工觀察 |
| `CREATED_BY` / `APPEARS_IN` | 畫師、作品來源 | Metadata、人工確認；AI 僅作候選 |
| `HAS_STYLE` / `HAS_MOOD` | 畫風或氛圍 | AI/人工觀察，可保留主觀性 |
| `CO_OCCURS_WITH` | 概念共同出現 | 統計及最小支持度，非因果 |
| `USER_RELATED` | 使用者自訂關聯 | 人工定義，不由重建自動覆蓋 |

每條 Edge 需記錄關聯類型、權重、證據來源與版本。權重是該類型的關聯強度，不一定是可信度，也不應直接拿不同類型的分數相互比較。需要區分 directed top-k 與 undirected confirmed relationship；相似度分數本身對稱不代表 top-k 選擇對稱。

## 4. Vector Search & Indexing

MVP 使用 pgvector exact cosine search 作準確率基準，資料量增大後採 HNSW。Qwen3-VL-Embedding-2B 預設 2048 維，8B 預設 4096 維，而 pgvector 目前的 HNSW `vector` 索引上限 2000 維、`halfvec` 索引上限 4000 維。因此不能直接對 2048 維 `vector` 欄位建立一般 HNSW。

上述 Qwen 維度僅為候選模型的索引例子，非全系統固定維度。Embedding 可由本機或外部 API 產生；每個 Profile 需保存可追溯的模型、部署/上游（可取得時）、維度與輸入契約，依實際維度及 pgvector 版本決定索引。全圖、區域、文字與圖文混合向量依輸入和 Profile 分離管理；Enriched 向量額外綁定標籤、描述等語意輸入版本。同維度、同模型名稱或同一 Gateway 均不足以證明向量空間相容。切換不相容 Provider/模型需新建向量空間並重新向量化，不得混入既有索引。上述是目標 Schema 的補充，正式欄位與 Region/Enriched 識別鍵需於 P2 設計 migration。

建議順序（2048 維候選模型示例）：

1. 保留原始 2048 維 `vector(2048)`，先做 exact search。
2. 若需要 HNSW，可在相同 Profile 內以 `halfvec(2048)` expression index 取得候選，再用原始 Float32 向量重新排序。或使用模型正式支援的 MRL 例如 1024 維，在品質驗證後以獨立 Profile 啟用。
3. 若 4096 維，halfvec HNSW 同樣超過 4000；使用模型支援的較低維度、其他索引策略或 exact search，需實驗比較。

不同 Profile 使用獨立表/Partition 或具相同維度約束的 Partial Index；不混算不同模型。範例 SQL（僅說明 index strategy）：

```sql
CREATE INDEX embeddings_2048_half_hnsw
ON embeddings_2048
USING hnsw ((embedding::halfvec(2048)) halfvec_cosine_ops);
```

查詢階段必須使用相符的索引表達式，並限定同一向量空間與有效 Asset；再用原向量 rerank。Cosine distance 使用 `<=>`，cosine similarity = `1 - distance`，不代表機率。

## 5. Graph Construction

- 每張新圖片先建立/更新 image node，從有效 Embedding 找 Top-K（初期 K=20 僅為候選預設），排除自身與已停用圖片；門檻需測量後設定。
- 新增圖片可能改變既有圖片的 Top-K，需透過反向候選更新或週期批次重建補齊；不要認為只計算新節點就能維護全域完全正確的 kNN Graph。
- Entity Resolution 先用來源 Tag、namespace、確定的 alias 匹配，模糊相似只提出候選。保留原名與來源；避免同名角色或不同畫師誤合併。
- 每張圖與概念建立具證據的 Edge；Graph Builder 以版本化的 deterministic rule 投影。重跑可更新或撤銷舊的 AI 邊，但不覆蓋人工關聯。
- 相似圖、Entity 與原始 Tag 可同時存在；預設只展現 active graph revision 和有效 Asset。MISSING 可保留歷史認知但不當可用圖顯示；DELETED 從查詢結果移除，按政策清理衍生資料。
- Graph Revision 及 Asset Generation 在提交時核對，避免模型更新、刪除、恢復等操作競態。

## 6. Visualization-friendly Queries

第一版提供以單張圖片或 Entity 為中心的 1–2 hop Subgraph、Top-K、Edge Explanation 與限定結果數的 BFS；後續再做最短路徑、Cluster、UMAP、Community Detection。整個 Graph 不必一次傳給瀏覽器，也不需要在 DB 儲存固定全域 Layout。視覺化座標由 UI 或可選的 Layout Worker 處理。

Knowledge Graph 與 Embedding Space 不同：前者表示關聯證據及關係類型，後者表示向量相似度。HNSW 本身的近似索引圖不等於使用者可解釋的知識圖譜。

## 7. References

- Headroom graph model: https://github.com/headroomlabs-ai/headroom/blob/main/headroom/memory/adapters/graph_models.py
- Headroom graph traversal: https://github.com/headroomlabs-ai/headroom/blob/main/headroom/memory/adapters/graph.py
- pgvector: https://github.com/pgvector/pgvector
- Qwen3-VL-Embedding: https://github.com/QwenLM/Qwen3-VL-Embedding

未執行 Migration、ANN Recall Benchmark 或圖片辨識測試。正式索引方案須以鎖定的 pgvector 版本及實際模型輸出確認。

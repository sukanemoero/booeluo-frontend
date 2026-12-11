import { contentRatingLabel, type ContentRatingSummary } from '../../core/content-rating.ts';
import { Badge } from './common.tsx';
import { TagChips } from './TagChips.tsx';

/** Read-only projection. Never promote model categories to native tags or
 * infer new categories from the grade or ordinary candidate tag spellings. */
export function ContentRatingDetails({ summary, historical = false }: { summary: ContentRatingSummary | null | undefined; historical?: boolean }) {
  const categories = summary?.categories ?? [];
  const high = summary?.analysisState === 'succeeded' && (summary.rating === 'questionable' || summary.rating === 'explicit');
  const empty = !summary || summary.analysisState !== 'succeeded' ? '尚無完成的分級資料。'
    : summary.detailState === 'failed' ? '細部分類未成功，分級仍保留。'
    : summary.detailState === 'skipped' ? '此分級不需細分類。'
    : historical ? '此筆分級記錄未附分類清單，請參考相關標籤證據。'
    : '沒有可顯示的專用分類（可能為舊版資料或人工抑制等原因）。';
  return <section className="inspector-stack" data-testid={historical ? 'content-rating-observation' : 'content-rating-details'}>
    <h3>{historical ? 'NSFW 分級證據' : 'NSFW 分級與專用分類標籤'}</h3>
    <span><Badge tone={high ? 'warning' : 'neutral'}>{contentRatingLabel(summary)}</Badge></span>
    <TagChips tags={categories} raw empty={empty}/>
    <p className="muted small">{historical ? '單筆來源紀錄不等於目前有效分類；以該 Revision 的 Snapshot 為準。' : 'AI 分類候選，並非 Booru 正式標籤或已驗證事實；不影響圖片存取權限。'}</p>
  </section>;
}

import { Badge } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { ContentRatingDisplayProps, ContentRatingSummary, Post } from './contract.ts';
import { concealContentRating, contentRatingLabel } from './content-rating.ts';
import './content-rating.css';

export function ContentRatingControl({ ratingDisplay, onRatingDisplayChange }: ContentRatingDisplayProps) {
  return <div className="toolbar content-rating-control">
    <label>圖庫 AI 分級顯示 <select aria-label="圖庫 AI 分級顯示" value={ratingDisplay} onChange={event => {
      const next = event.target.value;
      if (next === 'show' || next === 'conceal_high' || next === 'conceal_unrated') onRatingDisplayChange(next);
    }}>
      <option value="show">全部顯示（預設）</option>
      <option value="conceal_high">遮蔽 Questionable / Explicit</option>
      <option value="conceal_unrated">遮蔽 Q/E 及未完成分級</option>
    </select></label>
    <span className="small muted">僅本次瀏覽偏好；搜尋未取得分級時先遮蔽，不是安全或存取限制。</span>
  </div>;
}

export function ContentRatingBadge({ summary }: { summary: ContentRatingSummary | null | undefined }) {
  const tone = summary?.analysisState === 'succeeded' && (summary.rating === 'questionable' || summary.rating === 'explicit') ? 'warning' : 'neutral';
  return <span className="content-rating-label" data-testid="content-rating"><Badge tone={tone}>{contentRatingLabel(summary)}</Badge></span>;
}

export function ConcealedMedia() {
  return <span className="muted small content-rating-placeholder" role="status" data-testid="concealed-media"><Icon name="shield" /> 已依圖庫顯示偏好遮蔽</span>;
}

/** Preserve the card/ID/order; do not mount a media element when concealed. */
export function PostPreview({ post, ratingDisplay }: Pick<ContentRatingDisplayProps, 'ratingDisplay'> & { post: Post }) {
  return <div className="post-placeholder">{!post.media?.preview ? <Icon name="image" />
    : concealContentRating(post.nsfw, ratingDisplay) ? <ConcealedMedia />
    : <img className="live-thumbnail" src={post.media.preview} alt={`#${post.ref.postId}`} loading="lazy" />}</div>;
}

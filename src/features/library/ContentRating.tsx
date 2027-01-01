import { ThumbnailImage } from '../../shared/ui/ThumbnailImage.tsx';
import { RatingThumbnailFrame } from '../../shared/ui/RatingThumbnailFrame.tsx';
import { Badge } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { contentRatingDisplayOptions,type ContentRatingDisplayProps,type ContentRatingSummary,type Post } from './contract.ts';
import { concealContentRating, concealReason, contentRatingLabel } from './content-rating.ts';
import './content-rating.css';

/** Inline shortcut for collections; explanation and reset live in Settings. */
export function ContentRatingControl({ ratingDisplay, onRatingDisplayChange }: ContentRatingDisplayProps) {
  return <label className="content-rating-control" title="只影響圖片顯示，登入後可在使用者設定確認同步狀態。">
    <span className="sr-only">成人內容顯示</span>
    <select aria-label="成人內容顯示" value={ratingDisplay} onChange={event => {
      const next = contentRatingDisplayOptions.find(option=>option.value===event.target.value);
      if(next)onRatingDisplayChange(next.value);
    }}>
      {contentRatingDisplayOptions.map(option=><option key={option.value} value={option.value}>{option.shortLabel}</option>)}
    </select>
  </label>;
}

export function ContentRatingBadge({ summary }: { summary: ContentRatingSummary | null | undefined }) {
  const tone = summary?.analysisState === 'succeeded' && (summary.rating === 'questionable' || summary.rating === 'explicit') ? 'warning' : 'neutral';
  return <span className="content-rating-label" data-testid="content-rating"><Badge tone={tone}>{contentRatingLabel(summary)}</Badge></span>;
}

export function ConcealedMedia({ reason }: { reason?: string }) {
  return <span className="muted small content-rating-placeholder" role="status" data-testid="concealed-media"><Icon name="shield" /> {reason ? `已遮蔽（${reason}）` : '已依圖庫顯示偏好遮蔽'}</span>;
}

/** Preserve the card/ID/order; do not mount a media element when concealed. */
export function PostPreview({ post, ratingDisplay }: Pick<ContentRatingDisplayProps, 'ratingDisplay'> & { post: Post }) {
  const concealed=concealContentRating(post.nsfw,ratingDisplay,post.rating)||post.status==='deleted';
  const reason=post.status==='deleted'?'圖片已刪除':concealReason(post.nsfw,post.rating);
  return <RatingThumbnailFrame key={post.ref.instanceId+':'+post.ref.postId+':'+(post.asset?.contentRevision??post.change??'unknown')} summary={post.nsfw}>{concealed?<ConcealedMedia reason={reason}/>
    : <ThumbnailImage stagger className="live-thumbnail" sources={[post.media?.preview]} scope={post.ref.instanceId+':'+post.ref.postId+':'+(post.asset?.contentRevision??post.change??'unknown')} observation={post} alt={`#${post.ref.postId}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" fallback={<Icon name="image"/>}/>}</RatingThumbnailFrame>;
}

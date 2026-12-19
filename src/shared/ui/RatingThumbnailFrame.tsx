import { useLayoutEffect,useState,type ReactNode } from 'react';
import { motionTiming } from '../../core/motion.ts';
import { verifiedContentRating,type ContentRatingSummary } from '../../core/content-rating.ts';
import { useMotionAllowed } from './motion.ts';
import { usePagePresentation } from './loading-motion.tsx';
import './rating-thumbnail.css';

/** The outer box always exists independently of image readiness. Every
 * mounted card starts neutral, even for an already verified cached grade.
 * Later snapshots update the existing color without replaying gray entry. */
export function RatingThumbnailFrame({summary,children}:{summary:ContentRatingSummary|null|undefined;children:ReactNode}){
  const rating=verifiedContentRating(summary);
  const allowed=useMotionAllowed('gallery');
  const {pending}=usePagePresentation();
  const [shown,setShown]=useState<typeof rating>('unknown');
  useLayoutEffect(()=>{
    if(!allowed||rating==='unknown'){setShown(rating);return;}
    if(pending){return;}
    if(shown===rating)return;
    if(shown!=='unknown'){setShown(rating);return;}
    const timer=setTimeout(()=>setShown(rating),motionTiming.gallery.placeholderDelay);
    return()=>clearTimeout(timer);
  },[rating,allowed,pending,shown]);
  const visibleRating=!allowed?rating:rating==='unknown'?'unknown':pending?'unknown':shown;
  return <div className="post-placeholder thumbnail-frame rating-thumbnail" data-placeholder-rating={visibleRating}>
    <span className="rating-placeholder-tint" aria-hidden="true"/>{children}
  </div>;
}

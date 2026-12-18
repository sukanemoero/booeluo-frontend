import { useLayoutEffect,useRef,type ReactNode } from 'react';
import { Link } from '../navigation.tsx';
import { Icon } from './Icon.tsx';
import './side-drawer.css';
export function SideDrawer({title,href,busy,onClose,children}:{title:string;href:string;busy:boolean;onClose:()=>void;children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    const el=dialog.current;if(!el)return;
    const origin=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const overflow=document.body.style.overflow;document.body.style.overflow='hidden';
    el.showModal();heading.current?.focus({preventScroll:true});
    return ()=>{if(el.open)el.close();document.body.style.overflow=overflow;if(origin?.isConnected&&!origin.closest('[hidden],[inert]'))origin.focus({preventScroll:true});};
  },[]);
  return <dialog ref={dialog} className="side-drawer" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <header className="side-drawer-header"><h2 ref={heading} tabIndex={-1}>{title}</h2><div className="button-row">{!busy&&<Link className="text-link small" href={href}>完整工作頁</Link>}<button type="button" className="button small-button" aria-label="關閉工作詳情" disabled={busy} onClick={onClose}><Icon name="close"/></button></div></header>
    <div className="side-drawer-body">{children}</div>
  </dialog>;
}

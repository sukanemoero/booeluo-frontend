import { createContext, useContext, useSyncExternalStore } from 'react';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import type { NavigationPort } from '../core/navigation.ts';
const NavigationContext = createContext<NavigationPort | null>(null);
export function NavigationProvider({ navigation, children }: {
  navigation: NavigationPort;
  children: ReactNode;
}) {
  return <NavigationContext.Provider value={navigation}>{children}</NavigationContext.Provider>;
}
export function useNavigation(): NavigationPort {
  const value = useContext(NavigationContext);
  if (!value)
    throw new Error('NavigationProvider is required.');
  return value;
}
export function useLocation(): string {
  const navigation = useNavigation();
  return useSyncExternalStore(navigation.subscribe, navigation.getLocation);
}
export function useNavigate(): NavigationPort['navigate'] { return useNavigation().navigate; }
export function Link({ href, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
}) {
  const navigate = useNavigate();
  return <a {...props} href={href} onClick={(event) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.target || props.download)
      return;
    if (!href.startsWith('/') || href.startsWith('//'))
      return;
    event.preventDefault();
    navigate(href);
  }} />;
}

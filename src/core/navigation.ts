/** Navigation is a UI capability, not a backend endpoint or a global singleton. */
export interface NavigationPort {
  getLocation(): string;
  subscribe(listener: () => void): () => void;
  navigate(path: string, replace?: boolean): void;
}

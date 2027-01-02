export type IconName = 'grid' | 'upload' | 'tag' | 'heart' | 'folder' | 'clock' | 'search' | 'jobs' | 'server' | 'settings' | 'gear' | 'offline' | 'arrow' | 'refresh' | 'close' | 'menu' | 'image' | 'shield' | 'sun' | 'moon' | 'check' | 'chevron' | 'alert' | 'help' | 'maximize' | 'minimize' | 'plus' | 'more' | 'graph' | 'atlas' | 'review' | 'pulse';
const paths: Record<IconName, string> = {
  plus:'M12 5v14 M5 12h14', more:'M5 12h.01 M12 12h.01 M19 12h.01',
  graph: 'M6 6h.01 M18 6h.01 M12 18h.01 M7.5 7.5l3.5 9 M16.5 7.5l-3.5 9 M8 6h8 M4 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M16 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M10 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  atlas: 'M4 19h16 M4 5v14 M8 14h.01 M11 9h.01 M15 12h.01 M17 7h.01 M12 15h.01',
  review: 'M9 4h6v3H9z M5 7h14v13H5z M8.5 13.5l2 2 5-5',
  pulse: 'M3 12h4l2.5-7 5 14L17 12h4',
  gear: 'M10 3h4l.6 2.5 1.5.9 2.5-.7 2 3.5-1.9 1.8v2l1.9 1.8-2 3.5-2.5-.7-1.5.9L14 21h-4l-.6-2.5-1.5-.9-2.5.7-2-3.5 1.9-1.8v-2L3.4 9.2l2-3.5 2.5.7 1.5-.9z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  maximize:'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5', minimize:'M9 4v5H4 M20 9h-5V4 M15 20v-5h5 M4 15h5v5',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z', upload: 'M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5', tag: 'M3 3h8l10 10-8 8L3 11z M7 7h.01', heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z', folder: 'M3 5h6l2 3h10v12H3z', clock: 'M12 8v5l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0', search: 'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0', jobs: 'M8 5h13 M8 12h13 M8 19h13 M3 5h.01 M3 12h.01 M3 19h.01', server: 'M3 3h18v7H3z M3 14h18v7H3z M7 6h.01 M7 17h.01', settings: 'M4 7h16 M4 17h16 M8 4v6 M16 14v6', offline: 'M3 3l18 18 M2 8a16 16 0 0 1 3-2 M9 4a16 16 0 0 1 13 4 M5 12a10 10 0 0 1 4-2 M15 11a10 10 0 0 1 4 1 M8.5 15.5a5 5 0 0 1 7 0 M12 20h.01', arrow: 'M4 12h16 M14 6l6 6-6 6', refresh: 'M20 7v5h-5 M4 17v-5h5 M6 6a8 8 0 0 1 13 2 M18 18a8 8 0 0 1-13-2', close: 'M6 6l12 12 M6 18L18 6', menu: 'M4 6h16 M4 12h16 M4 18h16', image: 'M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5 M15 7h.01', shield: 'M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6', sun: 'M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1 M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0', moon: 'M21 13a9 9 0 0 1-10-10A9 9 0 1 0 21 13', check: 'M4 12l5 5L20 6', chevron: 'M9 5l7 7-7 7', alert:'M12 3L22 20H2z M12 9v4 M12 17h.01', help:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M9.5 9a2.5 2.5 0 1 1 3.7 2.2c-1.2.7-1.2 1.8-1.2 2.8 M12 17h.01',
};
export function Icon({ name, className = '' }: {
  name: IconName;
  className?: string;
}) { return <svg className={`icon ${className}`} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>; }

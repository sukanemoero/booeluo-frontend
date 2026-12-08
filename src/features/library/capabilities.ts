import type { CapabilityDefinition } from '../../core/capabilities.ts';
export function libraryCapabilities(): readonly CapabilityDefinition[] {
  return [
    { id: 'library.posts', label: '所有圖片', configured: true, implemented: true, dependency: 'booru', workspace: true },
    { id: 'library.tags', label: '標籤', configured: true, implemented: true, dependency: 'booru', workspace: true },
    { id: 'library.pools', label: '圖片集', configured: true, implemented: true, dependency: 'booru', workspace: true },
    { id: 'library.favorites', label: '收藏', configured: true, implemented: false },
    { id: 'library.history', label: '歷史紀錄', configured: true, implemented: false },
    { id: 'library.metadata-edit', label: '編輯 Metadata', configured: true, implemented: false },
  ];
}

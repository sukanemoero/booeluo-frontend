import type { CapabilityDefinition } from '../../core/capabilities.ts';
export function libraryCapabilities(): readonly CapabilityDefinition[] {
  return [
    { id: 'library.posts', label: '所有圖片', configured: true, implemented: true, dependency: 'booru', workspace: true },
    { id: 'library.tags', label: '標籤', configured: true, implemented: true, dependency: 'booru', workspace: true },
    { id: 'library.pools', label: '圖片集', configured: true, implemented: true, dependency: 'booru', workspace: true },
    { id: 'library.post-favorited-by', label: '收藏者（唯讀）', configured: true, implemented: true, dependency: 'booru' },
    { id: 'library.favorites', label: '收藏', configured: true, implemented: false },
    { id: 'library.history', label: '上傳歷史', configured: true, implemented: true, dependency: 'processing', workspace: true },
    { id: 'library.soft-delete', label: '軟刪除（逐 Post 授權）', configured: true, implemented: true, dependency: 'booru' },
    { id: 'library.hard-delete', label: '永久刪除', configured: true, implemented: false },
    { id: 'library.metadata-edit', label: '編輯 Metadata（逐 Post 授權）', configured: true, implemented: true, dependency: 'booru-edit' },
  ];
}

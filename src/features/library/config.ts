import { choice, integer, object } from '../../core/config/validation.ts';
export function parseLibraryConfig(value: unknown) {
  const r = object(value, 'modules.library', ['pageSize', 'thumbnailSize']);
  return { pageSize: integer(r.pageSize, 'modules.library.pageSize', 1, 100), thumbnailSize: choice(r.thumbnailSize, 'modules.library.thumbnailSize', ['small', 'medium', 'large']) } as const;
}

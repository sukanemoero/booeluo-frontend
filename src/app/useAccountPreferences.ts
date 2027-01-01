import { useEffect, useRef, useState } from 'react';
import {
  PreferencesSyncController,
  type UserPreferenceChanges,
  type UserPreferences,
} from '../features/core-registry/index.ts';
import { useInformationDensity } from '../shared/ui/Information.tsx';
import type { InformationDensity } from '../shared/ui/information-state.ts';
import { readTheme, browserStorage, writeTheme, type Theme } from '../infrastructure/preferences/theme.ts';
import type { AppScope } from './composition.ts';

export function useAccountPreferences(
  scope: AppScope,
  subject: string | null,
  readable: boolean,
  writable: boolean,
) {
  const api = scope.coreRegistry;
  const [theme, setTheme] = useState<Theme>(() => readTheme(scope.config.app.theme, browserStorage()));
  const { setDensity } = useInformationDensity();
  const [ratingDisplay, setRating] = useState<UserPreferences['ratingDisplay']>(
    readable || scope.config.dataSource.bffAuth ? 'conceal_unrated' : 'show',
  );
  const [features, setFeatures] = useState<Readonly<Record<string, boolean>>>({});
  const [backend, setBackend] = useState<Readonly<Record<string, boolean>>>({});
  const [saved, setSaved] = useState<UserPreferences | null>(null);
  const [status, setStatus] = useState<'loading' | 'local' | 'ready' | 'saving' | 'failed' | 'readonly'>(
    readable ? 'loading' : 'local',
  );
  const [revision, reload] = useState(0);
  const controller = useRef<PreferencesSyncController | null>(null);
  useEffect(() => {
    if (!scope.backendFeatures) return;
    const ctrl = new AbortController();
    void scope.backendFeatures(ctrl.signal).then(
      (value) => {
        if (!ctrl.signal.aborted) setBackend(value);
      },
      () => {},
    );
    return () => ctrl.abort();
  }, [scope]);
  useEffect(() => {
    if (!api) return;
    const ctrl = new AbortController(),
      signal = ctrl.signal;
    if (readable) setStatus('loading');
    async function hydrate() {
      if (!api) return;
      const caps = await api.getCapabilities({ signal });
      if (signal.aborted) return;
      setFeatures(caps.uxFeatures ?? {});
      if (!readable || !subject || !api.getPreferences || caps.uxFeatures?.preferences_v1 !== true) {
        setStatus('local');
        return;
      }
      const current = await api.getPreferences({ signal });
      if (signal.aborted) return;
      setSaved(current);
      setRating(current.ratingDisplay);
      setTheme(current.theme);
      setDensity(current.density === 'normal' ? 'comfortable' : current.density);
      if (!writable || !api.updatePreferences) {
        setStatus('readonly');
        return;
      }
      const sync = new PreferencesSyncController(
        (generation, changes) => api.updatePreferences!(generation, changes, { signal }),
        (value) => {
          if (!signal.aborted) {
            setSaved(value);
            setStatus('ready');
          }
        },
        () => {
          if (!signal.aborted) setStatus('failed');
        },
      );
      sync.hydrate(subject, current);
      controller.current = sync;
      setStatus('ready');
    }
    void hydrate().catch(() => {
      if (!signal.aborted) setStatus(readable ? 'failed' : 'local');
    });
    return () => {
      ctrl.abort();
      controller.current?.reset();
      controller.current = null;
    };
  }, [api, subject, readable, writable, setDensity, revision]);
  function change(changes: UserPreferenceChanges) {
    if (status === 'failed' || !subject || !controller.current) return;
    setStatus('saving');
    controller.current.enqueue(subject, changes);
  }
  function changeTheme(next: Theme) {
    setTheme(next);
    if (!subject) writeTheme(next, browserStorage());
    change({ theme: next });
  }
  function changeDensity(next: InformationDensity) {
    setDensity(next);
    change({ density: next === 'comfortable' ? 'normal' : next });
  }
  function changeRating(next: UserPreferences['ratingDisplay']) {
    setRating(next);
    change({ rating_display: next });
  }
  return {
    theme,
    changeTheme,
    ratingDisplay,
    changeRating,
    changeDensity,
    change,
    saved,
    status,
    features,
    backend,
    revision,
    backendBuildInfo: backend.build_info_v1&&subject ? scope.backendBuildInfo : null,
    reload: () => reload((n) => n + 1),
  };
}
export type AccountPreferences = ReturnType<typeof useAccountPreferences>;

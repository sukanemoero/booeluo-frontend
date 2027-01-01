import { useEffect, useState } from 'react';
import type { CoreRegistryAPI, CoreResource, ResourceImpact } from '../core-registry/index.ts';
import { impactSummary, inspectImpact, matchesImpact } from './impact.ts';

export function ImpactNotice({
  api,
  target,
  disabled,
  onConfirm,
}: {
  api: CoreRegistryAPI;
  target: CoreResource;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [result, setResult] = useState<ResourceImpact | null | undefined>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setResult(undefined);
    void inspectImpact(api, target, 'archive', ctrl.signal).then(
      (data) => {
        if (!ctrl.signal.aborted) setResult(data);
      },
      () => {
        if (!ctrl.signal.aborted) setResult(null);
      },
    );
    return () => ctrl.abort();
  }, [api, target, attempt]);
  const ready = matchesImpact(target, result ?? null, 'archive');
  return (
    <section aria-label="封存影響" aria-busy={result === undefined}>
      {result === undefined ? (
        <p role="status">正在查詢使用中的相依項目…</p>
      ) : !result?.complete ? (
        <p role="alert">無法確認全部相依項目。請重新載入資源，並確認服務支援影響查詢。</p>
      ) : result.affected.length ? (
        <>
          <p>{impactSummary(result)}請先改綁下列資源，再啟用新版。暫停不會解除綁定。</p>
          <ul>
            {result.affected.map((row) => (
              <li key={row.resourceId}>
                {row.name} · {row.depth === 1 ? '直接使用' : '間接使用'} · 版本 #{row.revisionId}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>
          {result.blocked ? '目前無法封存，請確認資源管理權限。' : '沒有使用中的相依項目。歷史工作會保留。'}
        </p>
      )}
      <div className="button-row">
        {result !== undefined && !ready && (
          <button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>
            重新查證
          </button>
        )}
        <button
          type="button"
          className="button ai-btn-danger"
          disabled={!ready || disabled}
          onClick={() => {
            if (ready && !disabled) {
              setResult(undefined);
              onConfirm();
            }
          }}
        >
          確認封存
        </button>
      </div>
    </section>
  );
}

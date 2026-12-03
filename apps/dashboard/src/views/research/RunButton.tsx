import { useState } from 'react';
import { api, chPath } from '../../api.ts';
import type { EnqueueResponse, RunKind } from '../../research-types.ts';
import { useAction, useApp } from '../../ui.tsx';

/** Owner action: enqueue a research run (the server worker executes it; the view refreshes when the job settles). */
export function RunButton({ channelId, kind, label, testId }: { channelId: string; kind: RunKind; label: string; testId: string }) {
  const { notify } = useApp();
  const { busy, run } = useAction();
  const [note, setNote] = useState<string | null>(null);
  const go = async () => {
    const r = await run(`research run ${kind}`, () => api.post<EnqueueResponse>(chPath(channelId, '/research/runs'), { kind }));
    if (r) {
      const msg = `${kind} job ${r.created ? 'queued' : 'already exists'}: ${r.job.id} (${r.job.state})`;
      setNote(msg);
      notify(msg);
    }
  };
  return (
    <span className="r-run">
      <button type="button" className="btn btn-primary btn-small" disabled={busy !== null} onClick={go} data-testid={testId}>
        {busy ? 'Requesting…' : label}
      </button>
      {note && (
        <span className="muted small" role="status">
          {note}
        </span>
      )}
    </span>
  );
}

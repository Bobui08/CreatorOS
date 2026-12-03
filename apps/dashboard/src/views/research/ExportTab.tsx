import { useEffect, useState } from 'react';
import { chPath, seg } from '../../api.ts';
import type { ExportResponse, RunRow } from '../../research-types.ts';
import { ErrorBox, Loading, Section, fmtTime, short, useResource } from '../../ui.tsx';
import { REmpty, downloadBlob, safeFileName } from './common.tsx';
import { RunButton } from './RunButton.tsx';

export function ExportTab({ channelId }: { channelId: string }) {
  const runs = useResource<RunRow[]>(chPath(channelId, '/research/runs?kind=EXPORT'));
  const [selected, setSelected] = useState<string | null>(null);
  const list = runs.data ?? [];
  useEffect(() => {
    if (list.length && (!selected || !list.some((r) => r.id === selected))) setSelected(list[0]!.id);
  }, [list, selected]);

  return (
    <div className="stack">
      <div className="banner banner-warn" data-testid="research-export-note">
        The A3 research export is <strong>not a calendar and not an approval</strong>. It hands ranked research to planning; nothing is scheduled or published.
      </div>
      <Section title="A3 research exports" testId="research-export" actions={<RunButton channelId={channelId} kind="EXPORT" label="Build A3 export" testId="research-export-btn" />}>
        {runs.error && <ErrorBox error={runs.error} onRetry={runs.reload} />}
        {!runs.data ? (
          !runs.error && <Loading label="Loading export runs…" />
        ) : list.length === 0 ? (
          <REmpty>No exports yet. Score candidates first, then press “Build A3 export”.</REmpty>
        ) : (
          <div className="table-wrap">
            <table data-testid="research-export-runs">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Cutoff</th>
                  <th>Created</th>
                  <th>Data class</th>
                  <th>Digest</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr
                    key={r.id}
                    className={`clickable${selected === r.id ? ' row-selected' : ''}`}
                    tabIndex={0}
                    onClick={() => setSelected(r.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelected(r.id);
                      }
                    }}
                    aria-label={`Open export ${r.id}`}
                  >
                    <td className="mono small">{short(r.id, 26)}</td>
                    <td className="small">{fmtTime(r.cutoff)}</td>
                    <td className="small">{fmtTime(r.created_at)}</td>
                    <td className="small">{r.data_class}</td>
                    <td className="mono small">{short(r.input_digest, 12)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {selected && <ExportDetail channelId={channelId} runId={selected} />}
    </div>
  );
}

function ExportDetail({ channelId, runId }: { channelId: string; runId: string }) {
  const res = useResource<ExportResponse>(chPath(channelId, `/research/exports/${seg(runId)}`));
  const base = `a3-export-${safeFileName(runId)}`;
  return (
    <Section title={<>Export <span className="mono small">{short(runId, 26)}</span></>} testId="research-export-detail">
      {res.error && <ErrorBox error={res.error} onRetry={res.reload} />}
      {!res.data ? (
        !res.error && <Loading label="Loading export…" />
      ) : (
        <>
          <div className="kv">
            <span>Digest</span>
            <span className="mono small break" data-testid="research-export-digest">
              {res.data.json.digest}
            </span>
            <span>As of</span>
            <span>{fmtTime(res.data.json.asOf)}</span>
            <span>Data class</span>
            <span>
              <span className={`r-dataclass ${res.data.json.dataClass === 'REAL' ? 'r-dataclass-real' : 'r-dataclass-fixture'}`}>{res.data.json.dataClass}</span>
            </span>
            <span>Profile</span>
            <span>rev {res.data.json.profileRevision}</span>
            <span>Candidates</span>
            <span>{res.data.json.candidates.length}</span>
            <span>Schema</span>
            <span className="mono small">{res.data.json.schemaVersion}</span>
          </div>
          <h3 className="sub">Unresolved ({res.data.json.unresolved.length})</h3>
          {res.data.json.unresolved.length === 0 ? (
            <p className="muted small">Nothing unresolved.</p>
          ) : (
            <ul className="r-list small">
              {res.data.json.unresolved.map((u, i) => (
                <li key={i}>{u}</li>
              ))}
            </ul>
          )}
          <div className="row-actions r-downloads">
            <button type="button" className="btn" onClick={() => downloadBlob(JSON.stringify(res.data!.json, null, 2), `${base}.json`, 'application/json')} data-testid="research-download-json">
              Download JSON
            </button>
            <button type="button" className="btn" onClick={() => downloadBlob(res.data!.csv, `${base}.csv`, 'text/csv')} data-testid="research-download-csv">
              Download CSV
            </button>
            <button type="button" className="btn" onClick={() => downloadBlob(res.data!.markdown, `${base}.md`, 'text/markdown')} data-testid="research-download-md">
              Download Markdown
            </button>
          </div>
          <p className="muted small">Not a calendar and not an approval.</p>
        </>
      )}
    </Section>
  );
}

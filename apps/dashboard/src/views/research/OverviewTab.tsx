import { api, chPath, seg } from '../../api.ts';
import type { ResearchJob, ResearchStatus, RunKind } from '../../research-types.ts';
import { ErrorBox, Loading, Section, fmtTime, short, useAction, useApp, type Resource } from '../../ui.tsx';
import { RChip, REmpty } from './common.tsx';

const RUN_KINDS: RunKind[] = ['OUTLIERS', 'TRENDS', 'SCORE', 'EXPORT'];
const CANCELLABLE = new Set(['QUEUED', 'RUNNING', 'RETRYABLE', 'BLOCKED']);
const RETRYABLE = new Set(['FAILED_FINAL', 'BLOCKED']);

export function ResearchOverview({ channelId, status, jobs }: { channelId: string; status: Resource<ResearchStatus>; jobs: Resource<ResearchJob[]> }) {
  if (status.error && !status.data) return <ErrorBox error={status.error} onRetry={status.reload} />;
  const s = status.data;
  if (!s) return <Loading label="Loading research status…" />;
  const c = s.counts;
  const counts: [string, number][] = [
    ['Evidence', c.evidence],
    ['Stale evidence', c.evidenceStale],
    ['Unknown freshness', c.evidenceUnknownFreshness],
    ['Claim conflicts', c.claimConflicts],
    ['Competitors', c.competitors],
    ['Videos', c.videos],
    ['Videos with views', c.videosWithViews],
    ['Trend imports', c.trendImports],
    ['Candidates', c.candidates],
    ['Imports', c.imports],
  ];
  const gaps = s.sources.filter((x) => x.status !== 'AVAILABLE' || x.evidenceCount === 0);
  const jobCounts = Object.entries(s.jobs);
  const nothing = c.evidence + c.competitors + c.videos + c.trendImports + c.candidates + c.imports === 0;

  return (
    <div className="stack">
      {status.error && <ErrorBox error={status.error} onRetry={status.reload} />}
      {s.profileRevision === null && (
        <div className="banner banner-warn">No research profile for this channel yet. Runs (outliers, trends, score, export) are refused until the owner sets one (CLI: wr research profile set).</div>
      )}
      <Section title="Counts" testId="research-overview-counts">
        {nothing && <REmpty>No research data yet. Start in Sources &amp; Import: import a Google Trends CSV, YouTube channel snapshots, then video snapshots.</REmpty>}
        <div className="r-stats">
          {counts.map(([k, v]) => (
            <div key={k} className="r-stat">
              <span className="muted small">{k}</span>
              <strong>{v.toLocaleString()}</strong>
            </div>
          ))}
        </div>
      </Section>

      <div className="grid">
        <Section title="Research jobs (by state)" testId="research-overview-jobs">
          {jobCounts.length === 0 ? (
            <REmpty>No research jobs yet. Commit an import or request a run.</REmpty>
          ) : (
            <div className="counts">
              {jobCounts.map(([k, v]) => (
                <span key={k} className="count">
                  <RChip value={k} /> <strong>{v}</strong>
                </span>
              ))}
            </div>
          )}
        </Section>
        <Section title="Latest run per kind" testId="research-overview-runs">
          <div className="kv">
            {RUN_KINDS.map((k) => {
              const r = s.latestRuns[k];
              return [
                <span key={`${k}-k`}>{k}</span>,
                <span key={`${k}-v`}>
                  {r ? (
                    <>
                      {fmtTime(r.created_at)} · cutoff {fmtTime(r.cutoff)} · <span className="mono small">{short(r.id, 22)}</span> · {r.data_class}
                    </>
                  ) : (
                    <span className="muted">never run</span>
                  )}
                </span>,
              ];
            })}
          </div>
        </Section>
      </div>

      <Section title="Source gaps" testId="research-overview-gaps">
        {gaps.length === 0 ? (
          <p className="muted">Every source is available and has evidence.</p>
        ) : (
          <ul className="plain-list r-gaps">
            {gaps.map((g) => (
              <li key={g.sourceId}>
                <strong>{g.sourceId}</strong> <RChip value={g.status} /> <span className="small">{g.statusReason}</span>
                {g.evidenceCount === 0 && <span className="muted small"> · no evidence recorded</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <JobsTable channelId={channelId} jobs={jobs} />
    </div>
  );
}

export function JobsTable({ channelId, jobs }: { channelId: string; jobs: Resource<ResearchJob[]> }) {
  const { confirm, notify } = useApp();
  const { busy, run } = useAction();
  const act = async (j: ResearchJob, a: 'cancel' | 'retry') => {
    if (a === 'cancel') {
      const c = await confirm({ title: `Cancel research job ${j.kind}?`, body: <p>{j.state === 'RUNNING' ? 'A running job is not interrupted: if it succeeds its result is kept; otherwise it ends as cancelled instead of retrying.' : 'The job will not run.'}</p>, confirmLabel: 'Cancel job', danger: true });
      if (!c.ok) return;
    }
    const r = await run(`research job ${a}`, () => api.post<ResearchJob>(chPath(channelId, `/research/jobs/${seg(j.id)}/${a}`), {}));
    if (r) notify(`Research job ${r.kind}: ${a} → ${r.state}`);
  };
  return (
    <Section
      title="Research jobs"
      testId="research-jobs"
      actions={
        <button type="button" className="btn btn-small" onClick={jobs.reload} data-testid="research-jobs-refresh">
          Refresh jobs
        </button>
      }
    >
      {jobs.error && <ErrorBox error={jobs.error} onRetry={jobs.reload} />}
      {!jobs.data ? (
        !jobs.error && <Loading label="Loading research jobs…" />
      ) : jobs.data.length === 0 ? (
        <REmpty>No research jobs yet.</REmpty>
      ) : (
        <div className="table-wrap">
          <table data-testid="research-jobs-table">
            <thead>
              <tr>
                <th>Kind</th>
                <th>State</th>
                <th>Reason</th>
                <th>Attempts</th>
                <th>Updated</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {jobs.data.slice(0, 50).map((j) => (
                <tr key={j.id}>
                  <td>
                    <strong>{j.kind}</strong>
                    <div className="mono muted small">{short(j.id, 22)}</div>
                  </td>
                  <td>
                    <RChip value={j.state} />
                    {j.cancelRequested && <span className="muted small"> cancel requested</span>}
                  </td>
                  <td className="small">{j.reason ?? '—'}</td>
                  <td>
                    {j.attempts}/{j.maxAttempts}
                  </td>
                  <td className="small">{fmtTime(j.updatedAt)}</td>
                  <td>
                    <div className="row-actions">
                      {CANCELLABLE.has(j.state) && !j.cancelRequested && (
                        <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => act(j, 'cancel')}>
                          Cancel
                        </button>
                      )}
                      {RETRYABLE.has(j.state) && (
                        <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => act(j, 'retry')}>
                          Retry
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { chPath } from '../api.ts';
import type { ResearchJob, ResearchStatus } from '../research-types.ts';
import { ErrorBox, NeedChannel, fmtTime, useApp, useResource } from '../ui.tsx';
import { ACTIVE_JOB_STATES } from './research/common.tsx';
import { ResearchOverview } from './research/OverviewTab.tsx';
import { SourcesTab } from './research/SourcesTab.tsx';
import { AudienceTab } from './research/AudienceTab.tsx';
import { CompetitorsTab } from './research/CompetitorsTab.tsx';
import { OutliersTab } from './research/OutliersTab.tsx';
import { TrendsTab } from './research/TrendsTab.tsx';
import { CandidatesTab } from './research/CandidatesTab.tsx';
import { ExportTab } from './research/ExportTab.tsx';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'sources', label: 'Sources & Import' },
  { id: 'audience', label: 'Audience' },
  { id: 'competitors', label: 'Competitors' },
  { id: 'outliers', label: 'Outliers' },
  { id: 'trends', label: 'Trends' },
  { id: 'candidates', label: 'Topic Candidates' },
  { id: 'export', label: 'Export' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** WR-01.A2 Market Research workspace. Research only: nothing here touches plans, approvals, runs or publishing. */
export function ResearchView() {
  const { channelId, bumpRefresh } = useApp();
  const [tab, setTab] = useState<TabId>('overview');
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const status = useResource<ResearchStatus>(channelId ? chPath(channelId, '/research/status') : null);
  const [fast, setFast] = useState(false);
  const jobs = useResource<ResearchJob[]>(channelId ? chPath(channelId, '/research/jobs') : null, { pollMs: fast ? 2000 : 10000 });
  const activeJobs = (jobs.data ?? []).filter((j) => ACTIVE_JOB_STATES.has(j.state));
  const active = activeJobs.length > 0;

  // Poll fast while research jobs are queued/running; when the last one settles, refresh every research read once.
  const wasActive = useRef(false);
  useEffect(() => {
    setFast(active);
    if (wasActive.current && !active) bumpRefresh();
    wasActive.current = active;
  }, [active, bumpRefresh]);

  // A job can be queued and settle between two polls (never seen as active). Also refresh once whenever the set of
  // settled jobs changes, so its results (export runs, scores, ...) appear without a manual Refresh.
  const settledSig = (jobs.data ?? [])
    .filter((j) => !ACTIVE_JOB_STATES.has(j.state))
    .map((j) => `${j.id}:${j.state}`)
    .sort()
    .join('|');
  const lastSettled = useRef<string | null>(null);
  useEffect(() => {
    if (!jobs.data) return;
    if (lastSettled.current !== null && lastSettled.current !== settledSig) bumpRefresh();
    lastSettled.current = settledSig;
  }, [jobs.data, settledSig, bumpRefresh]);

  if (!channelId)
    return (
      <div className="view">
        <h1 className="view-title">Market Research</h1>
        <NeedChannel />
      </div>
    );

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = TABS[next]!.id;
    setTab(id);
    tabRefs.current[id]?.focus();
  };

  const s = status.data;
  return (
    <div className="view research" data-testid="view-research">
      <div className="view-head">
        <h1 className="view-title">Market Research</h1>
        <div className="card-actions">
          <span className="muted small" aria-live="polite">
            {active ? `${activeJobs.length} research job(s) in progress — refreshing every 2 s` : 'no research jobs in progress'}
            {(jobs.loading || status.loading) && <span className="spinner spinner-inline" aria-hidden="true" />}
          </span>
          <button type="button" className="btn btn-small" onClick={bumpRefresh} data-testid="research-refresh">
            Refresh
          </button>
        </div>
      </div>

      <div className="r-header card" data-testid="research-header">
        <span className="r-header-item">
          <span className="muted small">channel</span> <span className="mono break">{channelId}</span>
        </span>
        {status.error && !s ? (
          <ErrorBox error={status.error} onRetry={status.reload} />
        ) : !s ? (
          <span className="muted small">loading research status…</span>
        ) : (
          <>
            <span className="r-header-item">
              <span className="muted small">profile</span>{' '}
              {s.profileRevision === null ? <span className="r-null" data-testid="research-null">unavailable — no research profile yet (owner: wr research profile set)</span> : <strong>rev {s.profileRevision}</strong>}
            </span>
            <span className="r-header-item">
              {s.dataClass === 'REAL' ? (
                <span className="r-dataclass r-dataclass-real" data-testid="research-dataclass">REAL data</span>
              ) : s.dataClass === 'FIXTURE' ? (
                <span className="r-dataclass r-dataclass-fixture" data-testid="research-dataclass">FIXTURE data — not real research</span>
              ) : (
                <span className="r-dataclass r-dataclass-none" data-testid="research-dataclass">data class unknown (no profile)</span>
              )}
            </span>
            <span className="r-header-item">
              <span className="muted small">as of</span> {fmtTime(s.asOf)}
            </span>
            <span className="r-header-item">
              <span className="muted small">sources</span>{' '}
              <span className="chip chip-info" data-testid="research-sources-mode">{s.mode.sources}</span>
            </span>
            <span className="r-header-item">
              <span className="muted small">public read</span>{' '}
              <span className={`chip ${s.publicReadEnabled ? 'chip-warn' : 'chip-muted'}`} data-testid="research-public-read" title="Read-only display; toggled by the owner from the CLI">
                {s.publicReadEnabled ? 'ENABLED' : 'DISABLED'}
              </span>
            </span>
          </>
        )}
        <span className="r-header-item">
          <span className="chip chip-muted" data-testid="research-publishing">Publishing: SIMULATION only / live disabled</span>
        </span>
      </div>

      <div className="r-tabs" role="tablist" aria-label="Market research sections" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`research-tabbtn-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`research-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={`r-tab${tab === t.id ? ' active' : ''}`}
            onClick={() => setTab(t.id)}
            ref={(el) => {
              tabRefs.current[t.id] = el;
            }}
            data-testid={`research-tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`research-panel-${tab}`} aria-labelledby={`research-tabbtn-${tab}`} className="r-panel" tabIndex={0}>
        {tab === 'overview' && <ResearchOverview channelId={channelId} status={status} jobs={jobs} />}
        {tab === 'sources' && <SourcesTab channelId={channelId} />}
        {tab === 'audience' && <AudienceTab channelId={channelId} />}
        {tab === 'competitors' && <CompetitorsTab channelId={channelId} />}
        {tab === 'outliers' && <OutliersTab channelId={channelId} />}
        {tab === 'trends' && <TrendsTab channelId={channelId} />}
        {tab === 'candidates' && <CandidatesTab channelId={channelId} />}
        {tab === 'export' && <ExportTab channelId={channelId} />}
      </div>
    </div>
  );
}

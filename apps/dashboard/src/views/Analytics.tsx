// A6 S3: read-only YouTube analytics view. Shows the store's state and reason, raw per-video values with their
// definitions, sync/authorization dates and stored report counts. No derived metrics, no secrets, nothing invented.
import { ResourceView, Section, StateChip, Tag, fmtTime, useApp, useResource } from '../ui.tsx';

interface YtStatus {
  state: 'NOT_CONNECTED' | 'REVOKED' | 'AUTHORIZATION_EXPIRED' | 'ACCESS_BLOCKED' | 'INSUFFICIENT_DATA' | 'STALE' | 'OK';
  reason: string;
  analyticsLive?: string;
  dataStatus?: string;
  dataReason?: string;
  freshness?: { state: string | null; lastSyncAgeDays: number | null; staleAfterDays: number };
  youtubeChannelId: string | null;
  lastSync: { at: string; window: string; requests: number; stoppedEarly: string | null; reports: Array<{ id: string; videoId: string | null; status: string; rows: number; reason: string | null }> } | null;
  authorization: { checkedAt: string | null; ageDays: number | null; recheckDue: boolean | null; state?: string | null; maxDays?: number };
  videos: { window: string | null; byVideo: Record<string, Record<string, number>> };
  stored: Array<{ report: string; n: number; latest: string }>;
  manualImports: Array<{ id: string; days: string; values: number }>;
  revenue: { state: string; reason: string };
  definitions: { views: string; engagedViews: string };
}
interface Learning {
  evidence: 'REAL' | 'FIXTURE' | 'NONE';
  eligibility?: { state: 'ELIGIBLE' | 'INELIGIBLE'; reasons: string[] };
  caveat: string;
  config: { metric: string; minAgeDays: number; minViews: number; minVideosPerArm: number; minRelativeDiff: number };
  arms: Array<{ arm: string; cohort: string; counted: number; median: number | null; relativeDiff: number | null; decision: string; reason: string }>;
  excluded: Array<{ videoId: string; reason: string }>;
  mapping: { slotRecords: string; mapped: number; unmappedVideos: string[]; unmappedSlots: string[]; refused: Array<{ file: string; reason: string }> };
  nextSlots: { slots: number; exploit: string[]; explore: string[]; note: string };
}
const COLS = ['views', 'engagedViews', 'estimatedMinutesWatched', 'averageViewDuration', 'averageViewPercentage', 'likes', 'comments', 'shares', 'subscribersGained', 'subscribersLost'] as const;
const LABEL: Record<string, string> = { views: 'Views', engagedViews: 'Engaged views', estimatedMinutesWatched: 'Watch time (min)', averageViewDuration: 'Avg view duration (s)', averageViewPercentage: 'Avg % viewed', likes: 'Likes', comments: 'Comments', shares: 'Shares', subscribersGained: 'Subs +', subscribersLost: 'Subs −' };

export function AnalyticsView() {
  const { channelId } = useApp();
  const res = useResource<YtStatus>(channelId ? `/api/channels/${encodeURIComponent(channelId)}/analytics/youtube` : null);
  const learn = useResource<Learning>(channelId ? `/api/channels/${encodeURIComponent(channelId)}/analytics/learning` : null);
  if (!channelId) return <div className="view" data-testid="view-analytics"><p className="muted">Select a channel.</p></div>;
  return (
    <div className="view" data-testid="view-analytics">
      <div className="view-head">
        <h1 className="view-title">Analytics (YouTube, real data only)</h1>
      </div>
      <ResourceView res={res} label="Loading analytics…">
        {(a) => (
          <>
            <div className={`banner ${a.state === 'OK' ? 'banner-ok' : 'banner-warn'}`} data-testid="yt-state">
              <StateChip state={a.state} /> {a.reason}
            </div>
            <div className="grid">
              <Section title="Sync" testId="yt-sync">
                <div className="kv">
                  <span>YouTube channel</span><span className="mono">{a.youtubeChannelId ?? '—'}</span>
                  <span>Analytics API</span><span data-testid="yt-live"><Tag tone={a.analyticsLive === 'VERIFIED' ? 'info' : 'warn'}>{a.analyticsLive ?? '—'}</Tag></span>
                  <span>Data</span><span data-testid="yt-data"><Tag tone={a.dataStatus === 'AVAILABLE' ? 'info' : 'warn'}>{a.dataStatus ?? '—'}</Tag> <span className="small">{a.dataReason ?? ''}</span></span>
                  <span>Freshness</span><span>{a.freshness?.state ?? '—'}{a.freshness?.lastSyncAgeDays != null ? ` (${a.freshness.lastSyncAgeDays} d)` : ''}</span>
                  <span>Last sync</span><span>{a.lastSync ? `${fmtTime(a.lastSync.at)} · window ${a.lastSync.window} · ${a.lastSync.requests} requests` : '—'}</span>
                  <span>Stopped early</span><span>{a.lastSync?.stoppedEarly ?? 'no'}</span>
                  <span>Authorization checked</span><span>{a.authorization.checkedAt ? `${fmtTime(a.authorization.checkedAt)} (${a.authorization.ageDays} d)` : '—'} {a.authorization.recheckDue && <Tag tone="warn">{a.authorization.state === 'EXPIRED' ? `expired (${a.authorization.maxDays ?? 30} days): API data deleted` : `re-check due before ${a.authorization.maxDays ?? 30} days`}</Tag>}</span>
                  <span>Revenue</span><span><Tag tone="muted">{a.revenue.state}</Tag> <span className="small">{a.revenue.reason}</span></span>
                </div>
              </Section>
              <Section title="Reports (last sync)" testId="yt-reports">
                {a.lastSync ? (
                  <div className="table-wrap"><table className="small">
                    <thead><tr><th>Report</th><th>Status</th><th>Rows</th><th>Reason</th></tr></thead>
                    <tbody>
                      {a.lastSync.reports.map((r) => (
                        <tr key={`${r.id}:${r.videoId ?? ''}`}><td className="mono">{r.id}{r.videoId ? ` · ${r.videoId}` : ''}</td><td><StateChip state={r.status} /></td><td>{r.rows}</td><td className="small">{r.reason ?? ''}</td></tr>
                      ))}
                    </tbody>
                  </table></div>
                ) : <p className="muted">No sync imported.</p>}
              </Section>
            </div>
            <Section title={<>Per video {a.videos.window && <span className="small">({a.videos.window}, YouTube Analytics API, raw)</span>}</>} testId="yt-videos">
              {Object.keys(a.videos.byVideo).length ? (
                <div className="table-wrap"><table className="small">
                  <thead><tr><th>Video</th>{COLS.map((c) => <th key={c}>{LABEL[c]}</th>)}</tr></thead>
                  <tbody>
                    {Object.entries(a.videos.byVideo).map(([v, m]) => (
                      <tr key={v}><td className="mono">{v}</td>{COLS.map((c) => <td key={c}>{m[c] ?? <span className="muted" title="not returned by the API">n/a</span>}</td>)}</tr>
                    ))}
                  </tbody>
                </table></div>
              ) : <p className="muted">INSUFFICIENT_DATA: no per-video values yet.</p>}
              <p className="small muted">Views: {a.definitions.views}. Engaged views: {a.definitions.engagedViews}.</p>
            </Section>
            <Section title="Learning (A7, association only)" testId="yt-learning">
              <ResourceView res={learn} label="Loading learning…">
                {(l) => (
                  <>
                    <p className="small" data-testid="yt-learning-evidence">
                      Evidence <Tag tone={l.evidence === 'REAL' ? 'info' : 'warn'}>{l.evidence}</Tag> · slot records {l.mapping.slotRecords} · {l.mapping.mapped} mapped
                      {l.eligibility?.state === 'INELIGIBLE' ? <> · <Tag tone="warn">VALUES WITHHELD</Tag> <span className="muted">{l.eligibility.reasons.join(', ')}</span></> : null}
                      {l.mapping.unmappedVideos.length > 0 && <> · {l.mapping.unmappedVideos.length} video(s) without a slot record (not counted)</>}
                    </p>
                    {l.arms.length ? (
                      <div className="table-wrap"><table className="small">
                        <thead><tr><th>Pillar</th><th>Cohort</th><th>Videos</th><th>Median {l.config.metric}</th><th>Decision</th><th>Why</th></tr></thead>
                        <tbody>
                          {l.arms.map((a) => (
                            <tr key={`${a.cohort}:${a.arm}`}><td>{a.arm}</td><td className="mono">{a.cohort}</td><td>{a.counted}</td><td>{a.median ?? <span className="muted">n/a</span>}</td><td><StateChip state={a.decision} /></td><td className="small">{a.reason}</td></tr>
                          ))}
                        </tbody>
                      </table></div>
                    ) : <p className="muted" data-testid="yt-learning-empty">INSUFFICIENT_DATA: no slot-mapped videos with per-video values yet.</p>}
                    <p className="small">Next {l.nextSlots.slots} slots: {l.nextSlots.note}.</p>
                    <p className="small muted">Rules: settled {l.config.minAgeDays} d, at least {l.config.minViews} views, {l.config.minVideosPerArm} videos per pillar, difference at least {Math.round(l.config.minRelativeDiff * 100)}%. {l.caveat}</p>
                  </>
                )}
              </ResourceView>
            </Section>
            <Section title="Stored values" testId="yt-stored">
              {a.stored.length ? a.stored.map((s) => <Tag key={s.report}>{`${s.report}: ${s.n} (to ${s.latest})`}</Tag>) : <p className="muted">None.</p>}
              {a.manualImports.length > 0 && <p className="small">Owner CSV imports: {a.manualImports.map((m) => `${m.days} (${m.values})`).join(', ')}</p>}
            </Section>
          </>
        )}
      </ResourceView>
    </div>
  );
}

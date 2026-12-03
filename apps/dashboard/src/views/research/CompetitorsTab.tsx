import { chPath } from '../../api.ts';
import type { Competitor } from '../../research-types.ts';
import { ErrorBox, Loading, Section, fmtTime, useResource } from '../../ui.tsx';
import { REmpty, SafeLink, Unavailable, fmtNum } from './common.tsx';

function Subscribers({ c }: { c: Competitor }) {
  if (c.subscribersStatus === 'HIDDEN') return <span className="r-null" data-testid="research-null">hidden by the channel</span>;
  if (c.subscribersStatus === 'UNKNOWN' || c.subscribers === null) return <Unavailable reason={c.subscribersStatus === 'UNKNOWN' ? 'unknown' : 'not recorded'} />;
  return (
    <>
      {c.subscribersStatus === 'ROUNDED' ? '≈ ' : ''}
      {fmtNum(c.subscribers)}
      {c.subscribersStatus === 'ROUNDED' && <span className="muted small"> (rounded)</span>}
    </>
  );
}

export function CompetitorsTab({ channelId }: { channelId: string }) {
  const res = useResource<Competitor[]>(chPath(channelId, '/research/competitors'));
  return (
    <Section title="Competitors (latest snapshot each)" testId="research-competitors" actions={<button type="button" className="btn btn-small" onClick={res.reload}>Refresh</button>}>
      {res.error && <ErrorBox error={res.error} onRetry={res.reload} />}
      {!res.data ? (
        !res.error && <Loading label="Loading competitors…" />
      ) : res.data.length === 0 ? (
        <REmpty>No competitors recorded. Import YouTube channel snapshots (wr.youtube-channels/1) in Sources &amp; Import, then video snapshots.</REmpty>
      ) : (
        <div className="table-wrap">
          <table data-testid="research-competitors-table">
            <thead>
              <tr>
                <th>Channel</th>
                <th>Subscribers</th>
                <th>Relevance</th>
                <th>Discovery</th>
                <th>Snapshot</th>
                <th>Videos by format</th>
              </tr>
            </thead>
            <tbody>
              {res.data.map((c) => (
                <tr key={c.competitorId}>
                  <td>
                    <strong>{c.title}</strong>
                    <div className="muted small">{c.handle ?? <span className="mono">{c.competitorId}</span>}</div>
                    <div className="small">
                      <SafeLink url={c.url} max={40} />
                    </div>
                  </td>
                  <td>
                    <Subscribers c={c} />
                  </td>
                  <td className="small r-wrap">
                    <strong>{c.relevance}/5</strong> — {c.relevanceReason}
                  </td>
                  <td className="small r-wrap">{c.discovery}</td>
                  <td className="small">
                    {fmtTime(c.observedAt)}
                    <div className="muted">
                      {c.snapshots} snapshot(s) · {c.evidenceClass}
                    </div>
                  </td>
                  <td className="small">
                    {c.videosByFormat.length === 0 ? (
                      <span className="muted">no video snapshots</span>
                    ) : (
                      <ul className="plain-list">
                        {c.videosByFormat.map((f) => (
                          <li key={f.format}>
                            {f.format}: {f.n} video(s), {f.withViews} with views, {f.n - f.withViews} without
                          </li>
                        ))}
                      </ul>
                    )}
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

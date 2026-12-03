import { Fragment, useState } from 'react';
import { chPath } from '../../api.ts';
import type { Competitor, OutlierOutput, RunDetail } from '../../research-types.ts';
import { ErrorBox, Loading, Section, fmtTime, short, useResource } from '../../ui.tsx';
import { Note, Num, RChip, REmpty, Unavailable } from './common.tsx';
import { RunButton } from './RunButton.tsx';

const bandText = (b: [number, number | null]) => `${b[0]}–${b[1] === null ? '∞' : b[1]} d`;

export function OutliersTab({ channelId }: { channelId: string }) {
  const run = useResource<RunDetail<OutlierOutput> | null>(chPath(channelId, '/research/runs/latest/OUTLIERS'));
  const comps = useResource<Competitor[]>(chPath(channelId, '/research/competitors'));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const names = new Map((comps.data ?? []).map((c) => [c.competitorId, c.title]));
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const r = run.data;
  const o = r?.output;
  return (
    <div className="stack">
      <Note testId="research-outlier-note">Ratio = views/day vs median of same channel+format+age band; not causality or viral probability.</Note>
      <Section title="Competitor outliers" testId="research-outliers" actions={<RunButton channelId={channelId} kind="OUTLIERS" label="Run outliers" testId="research-run-outliers" />}>
        {run.error && <ErrorBox error={run.error} onRetry={run.reload} />}
        {run.data === null && !run.error && run.loading ? (
          <Loading label="Loading latest outlier run…" />
        ) : !r || !o ? (
          !run.error && <REmpty>No outlier run yet. Import YouTube channel and video snapshots, then press “Run outliers”.</REmpty>
        ) : (
          <>
            <div className="kv">
              <span>Run</span>
              <span className="mono small break">{r.id}</span>
              <span>Cutoff</span>
              <span>{fmtTime(o.cutoff)}</span>
              <span>Computed</span>
              <span>
                {fmtTime(r.createdAt)} · {r.dataClass}
              </span>
              <span>Config</span>
              <span className="small">
                {o.config.version} · min peers {o.config.minPeers} (high confidence ≥ {o.config.highConfidencePeers}) · ratio ≥ {o.config.outlierRatio} · min age {o.config.minAgeDays} d · bands {o.config.ageBands.map(bandText).join(', ')}
              </span>
              <span>Counts</span>
              <span className="small">
                {o.counts.videos} videos · {o.counts.scored} scored · {o.counts.candidateOutliers} candidate outliers · {o.counts.insufficient} insufficient · {o.counts.excluded} excluded observations
              </span>
            </div>
            {o.results.length === 0 ? (
              <REmpty>The run had no videos to compare. Import video snapshots (wr.youtube-videos/1) and run again.</REmpty>
            ) : (
              <div className="table-wrap">
                <table data-testid="research-outliers-table">
                  <thead>
                    <tr>
                      <th>Video</th>
                      <th>Competitor</th>
                      <th>Format</th>
                      <th>Age band</th>
                      <th>Views</th>
                      <th>Views/day</th>
                      <th>Baseline median</th>
                      <th>Peers</th>
                      <th>Ratio</th>
                      <th>Confidence</th>
                      <th>Flags</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {o.results.map((x) => (
                      <Fragment key={x.videoId}>
                        <tr className={x.isCandidateOutlier ? 'r-row-hit' : ''}>
                          <td className="mono small">{x.videoId}</td>
                          <td className="small">{names.get(x.competitorId) ?? <span className="mono">{x.competitorId}</span>}</td>
                          <td className="small">{x.format}</td>
                          <td className="small">{x.ageBand ?? <Unavailable reason={x.ageDays === null ? 'age unknown' : 'outside configured bands'} />}</td>
                          <td>
                            <Num value={x.views} reason="views hidden/unknown" />
                          </td>
                          <td>
                            <Num value={x.velocity} reason="no views or age" />
                          </td>
                          <td>
                            <Num value={x.baselineMedian} reason="not enough peers" />
                          </td>
                          <td>{x.peerCount}</td>
                          <td>{x.ratio === null ? <Unavailable reason={x.ratioNullReason} /> : <strong>{x.ratio.toFixed(2)}×</strong>}</td>
                          <td>
                            <RChip value={x.confidence} />
                          </td>
                          <td className="small">
                            {x.isCandidateOutlier && <span className="chip chip-ok">candidate outlier</span>} {x.roundedInputs && <span className="chip chip-warn">rounded inputs</span>}
                            {!x.isCandidateOutlier && !x.roundedInputs && '—'}
                          </td>
                          <td>
                            <button type="button" className="btn btn-small" aria-expanded={open.has(x.videoId)} onClick={() => toggle(x.videoId)} disabled={x.excludedPeers.length === 0} title={x.excludedPeers.length === 0 ? 'No excluded peers' : undefined}>
                              {open.has(x.videoId) ? 'Hide' : `Excluded (${x.excludedPeers.length})`}
                            </button>
                          </td>
                        </tr>
                        {open.has(x.videoId) && (
                          <tr className="r-subrow">
                            <td colSpan={12}>
                              <strong className="small">Excluded peers</strong>
                              <ul className="plain-list small">
                                {x.excludedPeers.map((e, i) => (
                                  <li key={i}>
                                    <span className="mono">{e.videoId}</span> — {e.reason}
                                  </li>
                                ))}
                              </ul>
                              {x.peerVideoIds.length > 0 && <div className="muted small">Peers used: {x.peerVideoIds.join(', ')}</div>}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {o.excluded.length > 0 && (
              <details className="r-details">
                <summary>Observations excluded from the run ({o.excluded.length})</summary>
                <ul className="plain-list small">
                  {o.excluded.map((e, i) => (
                    <li key={i}>
                      <span className="mono">{e.videoId}</span> {e.obsId ? <span className="mono muted">({short(e.obsId, 16)})</span> : null} — {e.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <h3 className="sub">Sensitivity</h3>
            {!o.sensitivity || o.sensitivity.length === 0 ? (
              <p className="muted small">No sensitivity analysis in this run.</p>
            ) : (
              <div className="table-wrap">
                <table data-testid="research-outliers-sensitivity">
                  <thead>
                    <tr>
                      <th>Variant</th>
                      <th>Scored</th>
                      <th>Candidate outliers</th>
                      <th>Videos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.sensitivity.map((v) => (
                      <tr key={v.name}>
                        <td className="mono small">{v.name}</td>
                        <td>{v.scored}</td>
                        <td>{v.candidateOutliers.length}</td>
                        <td className="mono small r-wrap">{v.candidateOutliers.join(', ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Section>
    </div>
  );
}

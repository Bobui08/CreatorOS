import { chPath } from '../../api.ts';
import type { RunDetail, TermTrend, TrendSeriesRow, TrendsOutput } from '../../research-types.ts';
import { ErrorBox, Loading, Section, fmtTime, short, useResource } from '../../ui.tsx';
import { Note, Num, RChip, REmpty, Unavailable, pct } from './common.tsx';
import { RunButton } from './RunButton.tsx';

/** Group by import (= one Google Trends export = one comparison group). Values are never compared across groups. */
function groupBy<T>(xs: readonly T[], key: (x: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const arr = m.get(k);
    if (arr) arr.push(x);
    else m.set(k, [x]);
  }
  return [...m.entries()];
}

export function TrendsTab({ channelId }: { channelId: string }) {
  const run = useResource<RunDetail<TrendsOutput> | null>(chPath(channelId, '/research/runs/latest/TRENDS'));
  const series = useResource<TrendSeriesRow[]>(chPath(channelId, '/research/trends'));
  const trends = run.data?.output.trends ?? [];
  const groups = groupBy(trends, (t) => t.importId);
  const seriesGroups = groupBy(series.data ?? [], (s) => s.import_id);

  return (
    <div className="stack">
      <Note testId="research-trends-note">Units: relative interest 0–100 within one Google Trends export. Different exports are separate comparison groups and are never put on one axis or compared.</Note>
      <Section title="Trend analysis (latest run)" testId="research-trends" actions={<RunButton channelId={channelId} kind="TRENDS" label="Run trends" testId="research-run-trends" />}>
        {run.error && <ErrorBox error={run.error} onRetry={run.reload} />}
        {run.data === null && !run.error && run.loading ? (
          <Loading label="Loading latest trends run…" />
        ) : !run.data ? (
          !run.error && <REmpty>No trends run yet. Import a Google Trends CSV in Sources &amp; Import, then press “Run trends”.</REmpty>
        ) : (
          <>
            <p className="muted small">
              Run <span className="mono">{short(run.data.id, 24)}</span> · cutoff {fmtTime(run.data.cutoff)} · computed {fmtTime(run.data.createdAt)} · {run.data.dataClass}
            </p>
            {groups.length === 0 ? (
              <REmpty>The run found no committed trend exports retrieved before its cutoff. Import a Google Trends CSV (with retrievedAt) and run again.</REmpty>
            ) : (
              <div className="stack" data-testid="research-trends-table">
                {groups.map(([importId, ts]) => (
                  <TrendGroup key={importId} importId={importId} ts={ts} />
                ))}
              </div>
            )}
          </>
        )}
      </Section>

      <Section title="Imported trend series" testId="research-trend-series">
        {series.error && <ErrorBox error={series.error} onRetry={series.reload} />}
        {!series.data ? (
          !series.error && <Loading label="Loading trend series…" />
        ) : seriesGroups.length === 0 ? (
          <REmpty>No Google Trends exports committed yet. Import a Google Trends CSV.</REmpty>
        ) : (
          seriesGroups.map(([importId, rows]) => (
            <div key={importId} className="r-group">
              <h3 className="sub">
                Export <span className="mono">{short(importId, 22)}</span> — {rows[0]!.geo} · {rows[0]!.property} · {rows[0]!.category} · {rows[0]!.granularity}
                {rows[0]!.meta.retrievedAt ? ` · retrieved ${fmtTime(rows[0]!.meta.retrievedAt)}` : ''}
              </h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Term</th>
                      <th>Periods</th>
                      <th>Range</th>
                      <th>&lt;1</th>
                      <th>Missing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.term}>
                        <td>{r.term}</td>
                        <td>{r.points}</td>
                        <td className="small">
                          {r.start} → {r.end}
                        </td>
                        <td>{r.lt1}</td>
                        <td>{r.missing}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </Section>
    </div>
  );
}

function TrendGroup({ importId, ts }: { importId: string; ts: TermTrend[] }) {
  const h = ts[0]!;
  return (
    <div className="r-group" data-testid={`research-trend-group-${importId}`}>
      <h3 className="sub">
        Comparison group <span className="mono">{short(importId, 22)}</span> — {h.geo} · {h.property} · {h.category} · {h.granularity} · retrieved {fmtTime(h.retrievedAt)}
      </h3>
      <p className="muted small">relative interest 0–100 within this export only</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Term</th>
              <th>Recent mean</th>
              <th>Prior mean</th>
              <th>Growth</th>
              <th>Direction</th>
              <th>Coverage</th>
              <th>&lt;1</th>
              <th>Missing</th>
              <th>Freshness</th>
            </tr>
          </thead>
          <tbody>
            {ts.map((t) => (
              <tr key={`${t.seriesKey}-${t.term}`}>
                <td>
                  <strong>{t.term}</strong>
                  <div className="muted small">{t.periods} periods</div>
                </td>
                <td>
                  <Num value={t.recentMean} reason={t.nullReason ?? 'no known values'} />
                </td>
                <td>
                  <Num value={t.priorMean} reason={t.nullReason ?? 'no known values'} />
                </td>
                <td>{t.growth === null ? <Unavailable reason={t.nullReason} /> : `${t.growth >= 0 ? '+' : ''}${(t.growth * 100).toFixed(1)}%`}</td>
                <td>{t.direction ? <RChip value={t.direction} /> : <Unavailable reason={t.nullReason} />}</td>
                <td>{pct(t.coverage)}</td>
                <td>{t.lt1Periods}</td>
                <td>{t.missingPeriods}</td>
                <td>{t.stale ? <RChip value="STALE" /> : <RChip value="FRESH" />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

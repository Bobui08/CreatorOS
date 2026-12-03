import { useState } from 'react';
import { chPath } from '../../api.ts';
import type { EvidenceResponse } from '../../research-types.ts';
import { ErrorBox, Loading, Section, fmtTime, short, useResource } from '../../ui.tsx';
import { Note, Num, RChip, REmpty, SafeLink } from './common.tsx';
import { ProfileEditor } from './ProfileEditor.tsx';

const KINDS = ['demographic', 'pain-point', 'discussion'] as const;

export function AudienceTab({ channelId }: { channelId: string }) {
  const ev = useResource<EvidenceResponse>(chPath(channelId, '/research/evidence'));
  const [kind, setKind] = useState<string>('');
  const items = (ev.data?.items ?? []).filter((e) => (KINDS as readonly string[]).includes(e.kind) && (!kind || e.kind === kind));
  return (
    <div className="stack">
      <Note testId="research-age-note">Age bands in the profile are hypotheses; survey bins are never converted into the profile's bands.</Note>
      <ProfileEditor channelId={channelId} />
      <Section
        title="Audience evidence"
        testId="research-audience"
        actions={
          <label className="field field-inline">
            <span>Kind</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)} data-testid="research-audience-kind">
              <option value="">All audience kinds</option>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
        }
      >
        {ev.error && <ErrorBox error={ev.error} onRetry={ev.reload} />}
        {!ev.data ? (
          !ev.error && <Loading label="Loading evidence…" />
        ) : items.length === 0 ? (
          <REmpty>No demographic, pain-point or discussion evidence yet. Import an evidence file (schema wr.evidence/1) in Sources &amp; Import.</REmpty>
        ) : (
          <>
            <p className="muted small">Freshness as of {fmtTime(ev.data.asOf)}.</p>
            <div className="table-wrap">
              <table data-testid="research-audience-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>Excerpt</th>
                    <th>Metric</th>
                    <th>Freshness</th>
                    <th>Class</th>
                    <th>Region</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((e) => (
                    <tr key={e.evidenceId}>
                      <td className="small">
                        {e.kind}
                        <div className="mono muted">{short(e.evidenceId, 16)}</div>
                      </td>
                      <td className="small r-wrap">
                        {e.excerpt}
                        {e.conflicted && (
                          <div>
                            <RChip value="CONFLICT" />
                          </div>
                        )}
                      </td>
                      <td className="small">
                        {e.metricName ? (
                          <>
                            {e.metricName}: <Num value={e.value} reason={e.valueReason} /> {e.metricUnit ?? ''}
                            {e.metricDefinition && <div className="muted">{e.metricDefinition}</div>}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="small">
                        <RChip value={e.freshness.status} />
                        <div className="muted">
                          {e.freshness.ageDays === null ? `no ${e.freshness.basis}${e.publishedReason ? ` (${e.publishedReason})` : ''}` : `${e.freshness.ageDays} d old (limit ${e.freshness.limitDays} d, by ${e.freshness.basis})`}
                        </div>
                      </td>
                      <td className="small">
                        {e.evidenceClass}
                        <div className="muted">{e.reliability}</div>
                      </td>
                      <td className="small">
                        <strong>{e.region}</strong> <RChip value={e.regionMeaning} title={e.regionMeaning === 'TARGET' ? 'Region is the target market, not where the data was measured' : e.regionMeaning === 'MEASURED' ? 'Data was measured in this region' : 'Region meaning unknown'} />
                        <div className="muted">{e.regionMeaning === 'TARGET' ? 'target, not measured' : e.regionMeaning === 'MEASURED' ? 'measured here' : 'unknown meaning'}</div>
                      </td>
                      <td className="small">
                        {e.sourceId}
                        <div>
                          <SafeLink url={e.url} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>
    </div>
  );
}

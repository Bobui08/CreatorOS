import { useEffect, useState } from 'react';
import { api, chPath, seg } from '../../api.ts';
import { PRIORITIES, REVIEW_STATUSES, SCORE_COMPONENTS, type Candidate, type CandidateDetail, type CandidateList, type ReviewStatus, type ScoreResult } from '../../research-types.ts';
import { ErrorBox, Loading, Section, fmtTime, short, useAction, useApp, useResource } from '../../ui.tsx';
import { Note, Num, RChip, REmpty, Unavailable, pct } from './common.tsx';
import { RunButton } from './RunButton.tsx';

const basisLabel = (b: string) => (b === 'EDITORIAL_JUDGMENT' ? 'editorial judgment' : b.toLowerCase());
const NOT_SCORED = 'NOT_SCORED';

export function CandidatesTab({ channelId }: { channelId: string }) {
  const list = useResource<CandidateList>(chPath(channelId, '/research/candidates'));
  const [priority, setPriority] = useState('');
  const [pillar, setPillar] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const items = list.data?.items ?? [];
  const pillars = [...new Set(items.map((i) => i.candidate.body.pillar))].sort();
  const shown = items.filter((i) => (!priority || (i.score?.priority ?? NOT_SCORED) === priority) && (!pillar || i.candidate.body.pillar === pillar));
  const sel = items.find((i) => i.candidate.candidateId === selected) ?? null;

  return (
    <div className="stack">
      <Note testId="research-score-note">Scores rank research priority; they are not probabilities of views.</Note>
      <Section
        title="Topic candidates"
        testId="research-candidates"
        actions={
          <>
            <label className="field field-inline">
              <span>Priority</span>
              <select value={priority} onChange={(e) => setPriority(e.target.value)} data-testid="research-filter-priority">
                <option value="">All</option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
                <option value={NOT_SCORED}>not scored</option>
              </select>
            </label>
            <label className="field field-inline">
              <span>Pillar</span>
              <select value={pillar} onChange={(e) => setPillar(e.target.value)} data-testid="research-filter-pillar">
                <option value="">All</option>
                {pillars.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <RunButton channelId={channelId} kind="SCORE" label="Score now" testId="research-score-btn" />
          </>
        }
      >
        {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
        {!list.data ? (
          !list.error && <Loading label="Loading candidates…" />
        ) : items.length === 0 ? (
          <REmpty>No topic candidates yet. Candidates are proposed by the owner or a research agent (CLI/MCP); then press “Score now”.</REmpty>
        ) : (
          <>
            <p className="muted small">
              {list.data.scoreRunId ? (
                <>
                  Scored by run <span className="mono">{short(list.data.scoreRunId, 22)}</span> at {fmtTime(list.data.scoredAt)} (cutoff {fmtTime(list.data.cutoff)}). Order is the server ranking.
                </>
              ) : (
                'Not scored yet — press “Score now”.'
              )}
            </p>
            {shown.length === 0 ? (
              <REmpty>No candidates match these filters.</REmpty>
            ) : (
              <div className="table-wrap">
                <table data-testid="research-candidates-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Title</th>
                      <th>Pillar</th>
                      <th>Format</th>
                      <th>Priority</th>
                      <th>Conservative</th>
                      <th>Observed</th>
                      <th>Coverage</th>
                      <th>Confidence</th>
                      <th>Review</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((i) => {
                      const c = i.candidate;
                      const s = i.score;
                      return (
                        <tr
                          key={c.candidateId}
                          className={`clickable${selected === c.candidateId ? ' row-selected' : ''}`}
                          tabIndex={0}
                          onClick={() => setSelected(c.candidateId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelected(c.candidateId);
                            }
                          }}
                          aria-label={`Open candidate ${c.body.title}`}
                          data-testid={`research-candidate-row-${c.candidateId}`}
                        >
                          <td>{items.indexOf(i) + 1}</td>
                          <td>
                            <strong>{c.body.title}</strong>
                            <div className="mono muted small">
                              {c.candidateId} r{c.revision}
                            </div>
                          </td>
                          <td className="small">{c.body.pillar}</td>
                          <td className="small">{c.body.format}</td>
                          <td>{s ? <RChip value={s.priority} /> : <Unavailable reason="not scored" />}</td>
                          <td>{s ? <Num value={s.conservativeScore} reason="no known components" digits={1} /> : <Unavailable reason="not scored" />}</td>
                          <td>{s ? <Num value={s.observedScore} reason="no known components" digits={1} /> : <Unavailable reason="not scored" />}</td>
                          <td>{s ? pct(s.coverage) : <Unavailable reason="not scored" />}</td>
                          <td>{s ? <RChip value={s.confidence} /> : '—'}</td>
                          <td>
                            <RChip value={c.reviewStatus} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Section>
      {sel && <CandidateDetailPanel channelId={channelId} candidate={sel.candidate} score={sel.score} onClose={() => setSelected(null)} />}
    </div>
  );
}

function List({ items, empty = 'none' }: { items: readonly string[]; empty?: string }) {
  if (items.length === 0) return <span className="muted">{empty}</span>;
  return (
    <ul className="r-list">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

function CandidateDetailPanel({ channelId, candidate: c, score: s, onClose }: { channelId: string; candidate: Candidate; score: ScoreResult | null; onClose: () => void }) {
  const { notify } = useApp();
  const { busy, run } = useAction();
  const detail = useResource<CandidateDetail>(chPath(channelId, `/research/candidates/${seg(c.candidateId)}`));
  const [status, setStatus] = useState<ReviewStatus>(c.reviewStatus);
  const [note, setNote] = useState('');
  useEffect(() => {
    setStatus(c.reviewStatus);
    setNote('');
  }, [c.candidateId, c.revision, c.reviewStatus]);
  const b = c.body;

  const save = async () => {
    const body: Record<string, unknown> = { candidateId: c.candidateId, revision: c.revision, status };
    if (note.trim()) body.note = note.trim().slice(0, 500);
    const r = await run('candidate review', () => api.post<Candidate>(chPath(channelId, '/research/candidates/review'), body));
    if (r) notify(`Review tag for ${r.candidateId} r${r.revision}: ${r.reviewStatus} (research tag only — not an approval).`);
  };

  return (
    <section className="card" data-testid="research-candidate-detail" aria-label={`Candidate ${b.title}`}>
      <header className="card-head">
        <h2>
          {b.title} <span className="mono muted small">r{c.revision}</span>
        </h2>
        <div className="card-actions">
          <button type="button" className="btn btn-small" onClick={onClose}>
            Close
          </button>
        </div>
      </header>
      <div className="kv">
        <span>Angle</span>
        <span>{b.angle}</span>
        <span>Pain point</span>
        <span>{b.painPoint || '—'}</span>
        <span>Benefit</span>
        <span>{b.benefit || '—'}</span>
        <span>Hook concept</span>
        <span>{b.hookConcept || '—'}</span>
        <span>Distinctness</span>
        <span>{b.distinctness || '—'}</span>
        <span>Classification</span>
        <span>{b.classification} (hypothesis)</span>
        <span>Pillar / format</span>
        <span>
          {b.pillar} · {b.format} · {b.language}
        </span>
        <span>Required demo</span>
        <span>
          {b.requiredDemo.needed ? `needed — available: ${b.requiredDemo.available}` : 'not needed'}
          {b.requiredDemo.description ? ` — ${b.requiredDemo.description}` : ''}
        </span>
        <span>Monetization</span>
        <span>
          {b.monetization.route} · <RChip value={b.monetization.status} /> {b.monetization.notes}
        </span>
        <span>Data class</span>
        <span>{c.dataClass}</span>
        <span>Recheck at</span>
        <span>{fmtTime(b.recheckAt)}</span>
      </div>

      <h3 className="sub">Claims</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Claim</th>
              <th>Status</th>
              <th>Essential</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {b.claims.map((cl, i) => (
              <tr key={i}>
                <td className="small r-wrap">{cl.text}</td>
                <td>
                  <RChip value={cl.status} />
                </td>
                <td className="small">{cl.essential ? 'yes' : 'no'}</td>
                <td className="mono small r-wrap">{cl.evidenceIds.length ? cl.evidenceIds.join(', ') : <span className="muted">none</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid r-detail-grid">
        <div>
          <h3 className="sub">Counterevidence</h3>
          <List items={b.counterevidence} />
        </div>
        <div>
          <h3 className="sub">Unknowns</h3>
          <List items={b.unknowns} />
        </div>
        <div>
          <h3 className="sub">Hold reasons</h3>
          {s ? <List items={s.holdReasons} /> : <Unavailable reason="not scored" />}
        </div>
        <div>
          <h3 className="sub">Near-duplicates</h3>
          {s ? <List items={s.nearDuplicates.map((d) => `${d.candidateId} (similarity ${d.similarity.toFixed(2)})`)} /> : <Unavailable reason="not scored" />}
        </div>
      </div>

      <h3 className="sub">Score components</h3>
      <div className="table-wrap">
        <table data-testid="research-candidate-components">
          <thead>
            <tr>
              <th>Component</th>
              <th>Weight</th>
              <th>Score</th>
              <th>Contribution</th>
              <th>Basis</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {SCORE_COMPONENTS.map((k) => {
              const inp = b.components[k];
              const sc = s?.components.find((x) => x.key === k);
              const basis = sc?.basis ?? inp.basis;
              return (
                <tr key={k}>
                  <td className="small">{k}</td>
                  <td>{sc ? sc.weight : <Unavailable reason="not scored" />}</td>
                  <td>{inp.score === null ? <span className="r-null" data-testid="research-null">unknown</span> : inp.score}</td>
                  <td>{sc ? <Num value={sc.contribution} reason="unknown" digits={2} /> : '—'}</td>
                  <td className="small">{basisLabel(basis)}</td>
                  <td className="small r-wrap">
                    {inp.reason}
                    {inp.evidenceIds.length > 0 && <div className="mono muted">{inp.evidenceIds.join(', ')}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="sub">Explanation</h3>
      {s ? <p className="small r-wrap r-pre-line">{s.explanation}</p> : <Unavailable reason="not scored — press “Score now”" />}
      {s && (s.staleEvidence.length > 0 || s.conflictedEvidence.length > 0) && (
        <p className="small">
          {s.staleEvidence.length > 0 && (
            <>
              <RChip value="STALE" /> <span className="mono">{s.staleEvidence.join(', ')}</span>{' '}
            </>
          )}
          {s.conflictedEvidence.length > 0 && (
            <>
              <RChip value="CONFLICT" /> <span className="mono">{s.conflictedEvidence.join(', ')}</span>
            </>
          )}
        </p>
      )}

      <h3 className="sub">Revisions</h3>
      {detail.error && <ErrorBox error={detail.error} onRetry={detail.reload} />}
      {!detail.data ? (
        !detail.error && <Loading label="Loading revisions…" />
      ) : (
        <ul className="plain-list small">
          {detail.data.revisions.map((r) => (
            <li key={r.revision}>
              r{r.revision} · profile r{r.profile_revision} · {r.created_by} · {fmtTime(r.created_at)} · <span className="mono">{short(r.digest, 12)}</span>
            </li>
          ))}
        </ul>
      )}

      <h3 className="sub">Owner review tag</h3>
      <p className="muted small">A research tag only: it is not a plan approval and does not schedule anything.</p>
      <div className="r-form">
        <label className="field">
          <span>Tag (revision {c.revision})</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as ReviewStatus)} data-testid="research-review-select">
            {REVIEW_STATUSES.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Note (optional)</span>
          <input type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="research-review-note" />
        </label>
        <div className="form-actions">
          <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={save} data-testid="research-review-save">
            Save tag
          </button>
        </div>
      </div>
    </section>
  );
}

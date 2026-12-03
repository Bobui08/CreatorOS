import type { Overview } from '../types.ts';
import { HELD_STATES, JOB_STATES } from '../types.ts';
import { Empty, ResourceView, Section, StateChip, Tag, fmtTime, useResource } from '../ui.tsx';

function Counts({ counts, testId }: { counts: Record<string, number>; testId?: string }) {
  const keys = JOB_STATES.filter((s) => counts[s]);
  const extra = Object.keys(counts).filter((k) => !(JOB_STATES as readonly string[]).includes(k));
  const all = [...keys, ...extra];
  if (all.length === 0) return <span className="muted">no jobs</span>;
  return (
    <div className="counts" data-testid={testId}>
      {all.map((s) => (
        <span key={s} className={`count${HELD_STATES.has(s) ? ' count-held' : ''}`}>
          <StateChip state={s} /> <strong>{counts[s]}</strong>
        </span>
      ))}
    </div>
  );
}

export function OverviewView() {
  const res = useResource<Overview>('/api/overview', { pollMs: 5000 });
  return (
    <div className="view" data-testid="view-overview">
      <h1 className="view-title">Overview</h1>
      <ResourceView res={res} label="Loading overview…">
        {(o) => (
          <div className="grid">
            <Section title="Jobs (all channels)" testId="overview-jobs">
              <Counts counts={o.jobs} testId="overview-job-counts" />
            </Section>

            <Section title="Jobs per channel" testId="overview-channels">
              {o.channels.length === 0 ? (
                <Empty>No channels yet. Create one in Channels.</Empty>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Channel</th>
                        <th>Status</th>
                        <th>Jobs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {o.channels.map((c) => (
                        <tr key={c.id} data-testid={`overview-channel-${c.id}`}>
                          <td>
                            <div>{c.name}</div>
                            <div className="mono muted small">{c.id}</div>
                          </td>
                          <td>{c.paused ? <StateChip state="PAUSED" /> : <StateChip state="ACTIVE" />}</td>
                          <td>
                            <Counts counts={c.jobs} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <Section title={`Alerts (${o.alerts.length})`} testId="overview-alerts">
              {o.alerts.length === 0 ? (
                <Empty>No unacknowledged alerts.</Empty>
              ) : (
                <ul className="plain-list">
                  {o.alerts.map((a) => (
                    <li key={a.id} className="alert-item">
                      <Tag tone="danger">{a.kind}</Tag> {a.message} <span className="muted small">{fmtTime(a.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Budget" testId="overview-budget">
              <BudgetBlock budget={o.budget} />
            </Section>

            <Section title={<>Remote schedules <Tag tone="warn">SIMULATED</Tag></>} testId="overview-remote">
              {o.remoteSchedules.length === 0 ? (
                <Empty>No remote schedules. (A1 never schedules on a real platform.)</Empty>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Channel</th>
                        <th>Destination</th>
                        <th>Remote id</th>
                        <th>Scheduled for</th>
                      </tr>
                    </thead>
                    <tbody>
                      {o.remoteSchedules.map((r) => (
                        <tr key={r.id}>
                          <td className="mono">{r.channel_id}</td>
                          <td>
                            {r.destination} <Tag tone="warn">SIMULATED</Tag>
                          </td>
                          <td className="mono">{r.remote_id}</td>
                          <td>{fmtTime(r.remote_scheduled_for)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
          </div>
        )}
      </ResourceView>
    </div>
  );
}

export function BudgetBlock({ budget }: { budget: Overview['budget'] }) {
  return (
    <div data-testid="budget-summary">
      <div className="kv">
        <span>Budget</span>
        <strong>${budget.budgetUsd.toFixed(2)}</strong>
        <span>Dispatch</span>
        <strong>{budget.dispatchHalted ? <span className="chip chip-danger chip-held">HALTED (budget violation)</span> : <span className="chip chip-ok">OK</span>}</strong>
      </div>
      {budget.entries.length === 0 ? (
        <Empty>No ledger entries.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Kind</th>
                <th>Usage status</th>
                <th>Count</th>
                <th>Reported USD</th>
              </tr>
            </thead>
            <tbody>
              {budget.entries.map((e) => (
                <tr key={`${e.kind}-${e.usageStatus}`}>
                  <td>{e.kind}</td>
                  <td>{e.usageStatus}</td>
                  <td>{e.count}</td>
                  <td>{e.reportedUsd === null ? '—' : `$${e.reportedUsd.toFixed(4)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

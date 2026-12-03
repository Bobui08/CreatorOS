import { useState, type FormEvent } from 'react';
import { api, chPath } from '../api.ts';
import type { CalendarSlot, Plan } from '../types.ts';
import { MonthlyPlanner } from './MonthlyPlanner.tsx';
import { NeedChannel, ResourceView, Section, StateChip, Tag, short, useAction, useApp, useResource } from '../ui.tsx';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const newPlanId = () => `fx-${today().replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8)}`;

export function CalendarView() {
  const { channelId, notify } = useApp();
  const res = useResource<CalendarSlot[]>(channelId ? chPath(channelId, '/calendar') : null);
  const { busy, run } = useAction();
  const [start, setStart] = useState(today);
  const [days, setDays] = useState(3);
  const [planId, setPlanId] = useState(newPlanId);

  if (!channelId) return <div className="view"><h1 className="view-title">Calendar</h1><NeedChannel /></div>;

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run('generate fixture plan', () => api.post<Plan>(chPath(channelId, '/plans/fixture'), { planId, start, days }));
    if (r) {
      notify(`FIXTURE plan ${r.planId} v${r.version} proposed (${r.body.slots.length} slots). Review it before approving.`);
      setPlanId(newPlanId());
    }
  };

  return (
    <div className="view" data-testid="view-calendar">
      <h1 className="view-title">Calendar</h1>
      <MonthlyPlanner channelId={channelId} />
      <Section
        title={
          <>
            Generate plan <Tag tone="warn">FIXTURE</Tag>
          </>
        }
      >
        <p className="muted small">Deterministic stub planner (no AI planning in A1). One slot per day at 18:00 channel-local time, on every platform the channel has an account for.</p>
        <form className="inline-form" onSubmit={generate}>
          <label className="field">
            <span>Plan id</span>
            <input value={planId} onChange={(e) => setPlanId(e.target.value)} required pattern="[a-z0-9][a-z0-9_\-]{0,63}" data-testid="plan-id" />
          </label>
          <label className="field">
            <span>Start (channel-local date)</span>
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} required data-testid="plan-start" />
          </label>
          <label className="field field-narrow">
            <span>Days</span>
            <input type="number" min={1} max={31} value={days} onChange={(e) => setDays(Math.max(1, Math.min(31, Number(e.target.value) || 1)))} required data-testid="plan-days" />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy !== null} data-testid="gen-fixture-plan">
            {busy ? 'Generating…' : 'Generate fixture plan'}
          </button>
        </form>
      </Section>

      <Section title="Slots (latest plan versions)" testId="calendar-slots" actions={<button type="button" className="btn btn-small" onClick={res.reload}>Refresh</button>}>
        <ResourceView res={res} label="Loading calendar…" isEmpty={(d) => d.length === 0} emptyText="No plan slots for this channel. Generate a FIXTURE plan above.">
          {(slots) => (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Local time</th>
                    <th>UTC</th>
                    <th>Display times</th>
                    <th>Topic</th>
                    <th>Plan</th>
                    <th>Status</th>
                    <th>Intents</th>
                  </tr>
                </thead>
                <tbody>
                  {slots.map((s) => (
                    <tr key={`${s.planId}-${s.planVersion}-${s.slotId}`} data-testid={`slot-${s.planId}-${s.slotId}`}>
                      <td>
                        <div className="mono">{s.local}</div>
                        <div className="muted small">{s.timezone}</div>
                      </td>
                      <td className="mono">{s.utc ? s.utc.replace('T', ' ').slice(0, 16) + 'Z' : <span className="chip chip-danger">invalid local time</span>}</td>
                      <td className="small">
                        {s.display ? (
                          Object.entries(s.display).map(([z, t]) => (
                            <div key={z}>
                              <span className="muted">{z}:</span> <span className="mono">{t}</span>
                            </div>
                          ))
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <div>{s.topic}</div>
                        <div className="muted small">
                          {s.format} · {s.platforms.join(', ')}
                        </div>
                      </td>
                      <td className="mono small">
                        {s.planId} v{s.planVersion}
                      </td>
                      <td>
                        <StateChip state={s.status} testId={`slot-status-${s.planId}-${s.slotId}`} />
                        {s.authorizationId && <div className="mono muted small">{short(s.authorizationId, 14)}</div>}
                        {s.approvalProblems && s.approvalProblems.length > 0 && <div className="small warn" data-testid={`slot-problems-${s.planId}-${s.slotId}`}>{s.approvalProblems.join(", ")}</div>}
                      </td>
                      <td>
                        {s.intents.length === 0 ? (
                          <span className="muted">—</span>
                        ) : (
                          s.intents.map((i) => (
                            <div key={i.destination} className="small">
                              {i.destination} <StateChip state={i.state} /> <Tag tone="warn">SIM</Tag>
                            </div>
                          ))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ResourceView>
        {res.data && res.data.length > 0 && <p className="muted small">Times are computed server-side from the plan timezone; UTC column is the instant used for scheduling.</p>}
      </Section>
    </div>
  );
}

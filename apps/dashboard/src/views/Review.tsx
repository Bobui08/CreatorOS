import { useEffect, useMemo, useState } from 'react';
import { api, chPath, seg } from '../api.ts';
import type { Authorization, Job, Plan, StartRunResult } from '../types.ts';
import { Empty, NeedChannel, ResourceView, Section, StateChip, Tag, fmtTime, short, useAction, useApp, useResource } from '../ui.tsx';

const isCurrent = (a: Authorization) => a.status === 'APPROVED' && Date.parse(a.expiresAt) > Date.now();

export function ReviewView({ goJobs }: { goJobs: () => void }) {
  const { channelId, confirm, notify } = useApp();
  const plans = useResource<Plan[]>(channelId ? chPath(channelId, '/plans') : null);
  const auths = useResource<Authorization[]>(channelId ? chPath(channelId, '/authorizations') : null);
  const blocked = useResource<Job[]>(channelId ? chPath(channelId, '/jobs?state=BLOCKED') : null, { pollMs: 5000 });
  const { busy, run } = useAction();
  const [target, setTarget] = useState('');
  const [slotId, setSlotId] = useState('');
  const [lastRun, setLastRun] = useState<StartRunResult | null>(null);

  const current = useMemo(() => (auths.data ?? []).filter(isCurrent), [auths.data]);
  const approvedKey = (planId: string, v: number) => current.some((a) => a.scope.planId === planId && a.scope.planVersion === v);

  // Default the run target to the newest current authorization.
  useEffect(() => {
    const keys = current.map((a) => `${a.scope.planId}@${a.scope.planVersion}`);
    if (!keys.includes(target)) setTarget(keys[0] ?? '');
  }, [current, target]);
  useEffect(() => setLastRun(null), [channelId]);

  if (!channelId) return <div className="view"><h1 className="view-title">Review / Approval</h1><NeedChannel /></div>;

  const grouped = new Map<string, Plan[]>();
  for (const p of plans.data ?? []) grouped.set(p.planId, [...(grouped.get(p.planId) ?? []), p]);
  const [tPlan, tVer] = target ? [target.split('@')[0]!, Number(target.split('@')[1])] : ['', 0];
  const targetPlan = plans.data?.find((p) => p.planId === tPlan && p.version === tVer);

  const approve = async (p: Plan) => {
    const platforms = [...new Set(p.body.slots.flatMap((s) => s.platforms))];
    const c = await confirm({
      title: `Approve ${p.planId} v${p.version}?`,
      confirmLabel: 'Approve (simulated publish only)',
      body: (
        <div data-testid="approve-summary">
          <p>
            You are approving <strong>exactly this plan version</strong> for <strong>SIMULATED</strong> publishing only. Nothing is sent to any real platform, no live agent runs, budget stays <strong>$0</strong>.
          </p>
          <ul className="plain-list">
            <li>Plan: <span className="mono">{p.planId}</span> v{p.version} — {p.body.title}</li>
            <li>Digest: <span className="mono">{short(p.digest, 24)}</span></li>
            <li>Window: {p.body.window.start} → {p.body.window.end} ({p.body.timezone})</li>
            <li>{p.body.slots.length} slot(s), max {p.body.maxPerDay}/day, platforms: {platforms.join(', ') || '—'}</li>
            {platforms.includes('tiktok') && <li>TikTok requires per-post consent (manual step).</li>}
          </ul>
          <p className="muted small">The approval is sealed to this digest; any change creates a new version that needs a new approval. You can revoke it below.</p>
        </div>
      ),
    });
    if (!c.ok) return;
    const r = await run(`approve ${p.planId} v${p.version}`, () => api.post<Authorization>(chPath(channelId, `/plans/${seg(p.planId)}/versions/${p.version}/approve`), {}));
    if (r) notify(`Approved ${p.planId} v${p.version} (authorization ${r.id}, simulated only).`);
  };
  const revoke = async (a: Authorization) => {
    const c = await confirm({ title: `Revoke authorization ${a.id}?`, body: <p>Simulated publishing for {a.scope.planId} v{a.scope.planVersion} will be refused from now on.</p>, confirmLabel: 'Revoke', danger: true });
    if (!c.ok) return;
    await run(`revoke ${a.id}`, () => api.post(chPath(channelId, `/authorizations/${seg(a.id)}/revoke`), {}));
  };
  const startRun = async () => {
    if (!tPlan) return;
    const body: Record<string, unknown> = { planId: tPlan, version: tVer };
    if (slotId) body.slotId = slotId;
    const r = await run('start simulated run', () => api.post<StartRunResult>(chPath(channelId, '/runs'), body));
    if (r) {
      setLastRun(r);
      notify(`Simulated run ${r.runId} started (${r.jobs.length} jobs).`);
    }
  };

  return (
    <div className="view" data-testid="view-review">
      <h1 className="view-title">Review / Approval</h1>

      <Section title={<>Start run <Tag tone="warn">SIMULATED</Tag></>} testId="start-run-section">
        {current.length === 0 ? (
          <Empty>No current approval. Approve a plan version below first.</Empty>
        ) : (
          <div className="inline-form">
            <label className="field">
              <span>Approved plan version</span>
              <select value={target} onChange={(e) => { setTarget(e.target.value); setSlotId(''); }} data-testid="run-target">
                {current.map((a) => (
                  <option key={a.id} value={`${a.scope.planId}@${a.scope.planVersion}`}>
                    {a.scope.planId} v{a.scope.planVersion}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Slot</span>
              <select value={slotId} onChange={(e) => setSlotId(e.target.value)} data-testid="run-slot">
                <option value="">First slot (default)</option>
                {targetPlan?.body.slots.map((s) => (
                  <option key={s.slotId} value={s.slotId}>
                    {s.localDate} {s.localTime} — {s.topic}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-primary" onClick={startRun} disabled={busy !== null || !tPlan} data-testid="start-run">
              Start simulated run
            </button>
          </div>
        )}
        {lastRun && (
          <div className="banner banner-ok" data-testid="run-started">
            Run <span className="mono">{lastRun.runId}</span> started for slot <span className="mono">{lastRun.slotId}</span>: {lastRun.jobs.length} jobs
            {lastRun.includePublish ? ' (incl. simulated publish)' : ''}.{' '}
            <button type="button" className="btn btn-small" onClick={goJobs}>
              Watch jobs
            </button>
          </div>
        )}
      </Section>

      <Section title="Plans" testId="plans" actions={<button type="button" className="btn btn-small" onClick={plans.reload}>Refresh</button>}>
        <ResourceView res={plans} label="Loading plans…" isEmpty={(d) => d.length === 0} emptyText="No plans yet. Generate a FIXTURE plan in Calendar.">
          {() => (
            <div className="stack">
              {[...grouped.entries()].map(([planId, versions]) => (
                <div key={planId} className="plan" data-testid={`plan-${planId}`}>
                  <h3 className="sub mono">{planId}</h3>
                  {[...versions].sort((a, b) => b.version - a.version).map((p) => {
                    const approved = approvedKey(p.planId, p.version);
                    return (
                      <details key={p.version} className="plan-version" open={p.status === 'PROPOSED'}>
                        <summary>
                          <span>v{p.version}</span> <StateChip state={p.status} /> {approved && <StateChip state="APPROVED" />} <span className="muted">{p.body.title}</span>
                        </summary>
                        <div className="kv">
                          <span>Digest</span>
                          <span className="mono break">{p.digest}</span>
                          <span>Window</span>
                          <span>
                            {p.body.window.start} → {p.body.window.end} ({p.body.timezone}), max {p.body.maxPerDay}/day
                          </span>
                          <span>Proposed</span>
                          <span>
                            by {p.proposedBy} at {fmtTime(p.createdAt)}
                          </span>
                          {p.body.notes && (
                            <>
                              <span>Notes</span>
                              <span>{p.body.notes}</span>
                            </>
                          )}
                        </div>
                        <div className="table-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Slot</th>
                                <th>Local</th>
                                <th>Topic</th>
                                <th>Platforms</th>
                                <th>Format / claim / money</th>
                              </tr>
                            </thead>
                            <tbody>
                              {p.body.slots.map((s) => (
                                <tr key={s.slotId}>
                                  <td className="mono">{s.slotId}</td>
                                  <td className="mono">
                                    {s.localDate} {s.localTime}
                                  </td>
                                  <td>{s.topic}</td>
                                  <td>{s.platforms.join(', ')}</td>
                                  <td className="small">
                                    {s.format} / {s.claimType} / {s.monetization}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div className="row-actions">
                          {p.status === 'PROPOSED' && !approved && (
                            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => approve(p)} data-testid={`approve-${p.planId}-${p.version}`}>
                              Approve v{p.version}…
                            </button>
                          )}
                          {p.status === 'SUPERSEDED' && <span className="muted small">Superseded: only the latest version can be approved.</span>}
                          {approved && <span className="muted small">Approved (simulated publish only).</span>}
                        </div>
                      </details>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </ResourceView>
      </Section>

      <Section title="Authorizations" testId="authorizations">
        <ResourceView res={auths} label="Loading authorizations…" isEmpty={(d) => d.length === 0} emptyText="No authorizations yet.">
          {(list) => (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Id</th>
                    <th>Plan</th>
                    <th>Status</th>
                    <th>Scope</th>
                    <th>Window (UTC)</th>
                    <th>Expires</th>
                    <th>Seal</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((a) => {
                    const expired = a.status === 'APPROVED' && !isCurrent(a);
                    return (
                      <tr key={a.id} data-testid={`auth-${a.id}`}>
                        <td className="mono small">{a.id}</td>
                        <td className="mono">
                          {a.scope.planId} v{a.scope.planVersion}
                        </td>
                        <td>
                          <StateChip state={a.status} /> {expired && <span className="chip chip-warn">EXPIRED</span>}
                        </td>
                        <td className="small" data-testid={`auth-scope-${a.id}`}>
                          {a.scope.platforms.join(', ') || '—'} · ${a.scope.budgetUsd}
                          {a.scope.perPostConsentRequired.length > 0 && <> · per-post consent: {a.scope.perPostConsentRequired.join(', ')}</>}
                          <div className="mono muted">scope {short(a.scopeDigest, 16)}</div>
                        </td>
                        <td className="small mono">
                          {a.scope.windowStartUtc.slice(0, 16)} → {a.scope.windowEndUtc.slice(0, 16)}
                        </td>
                        <td className="small">{fmtTime(a.expiresAt)}</td>
                        <td className="mono small">{a.seal}</td>
                        <td>
                          {a.status === 'APPROVED' && (
                            <button type="button" className="btn btn-small btn-danger" disabled={busy !== null} onClick={() => revoke(a)} data-testid={`revoke-${a.id}`}>
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </ResourceView>
      </Section>

      <Section title={<>Publish gate <Tag tone="warn">SIMULATED</Tag></>} testId="publish-gate" actions={<button type="button" className="btn btn-small" onClick={blocked.reload}>Refresh</button>}>
        <p className="muted small">The gate re-checks the sealed approval, scope, window, QA and rights immediately before every (simulated) publish. Publish jobs it holds are listed with every blocking reason.</p>
        <ResourceView res={blocked} label="Loading gate results…" isEmpty={(d) => !d.some((j) => j.kind === 'publish')} emptyText="No publish job is held by the gate.">
          {(list) => (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Destination</th>
                    <th>State</th>
                    <th>Gate reasons</th>
                    <th>Run</th>
                  </tr>
                </thead>
                <tbody>
                  {list
                    .filter((j) => j.kind === 'publish')
                    .map((j) => (
                      <tr key={j.id} className="row-held" data-testid={`gate-${j.id}`}>
                        <td>
                          {j.destination ?? '—'} <Tag tone="warn">SIM</Tag>
                        </td>
                        <td>
                          <StateChip state={j.state} />
                        </td>
                        <td className="small reason-held" data-testid={`gate-reason-${j.id}`}>
                          {j.reason ?? 'no reason recorded'}
                        </td>
                        <td className="mono small">{short(j.runId, 14)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </ResourceView>
      </Section>
    </div>
  );
}

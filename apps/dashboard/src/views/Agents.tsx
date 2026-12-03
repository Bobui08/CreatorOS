import { api } from '../api.ts';
import type { AgentStatus } from '../types.ts';
import { ResourceView, Section, StateChip, Tag, fmtTime, useAction, useApp, useResource } from '../ui.tsx';

export function AgentsView() {
  const res = useResource<AgentStatus>('/api/agents');
  const { notify } = useApp();
  const { busy, run } = useAction();
  const discover = async () => {
    const r = await run('discover CLIs', () => api.post<AgentStatus>('/api/agents/discover', {}));
    if (r) notify(`Discovery done: ${r.providers.filter((p) => p.capability?.installed === 'INSTALLED').length} CLI(s) found (read-only, --version only).`);
  };
  return (
    <div className="view" data-testid="view-agents">
      <div className="view-head">
        <h1 className="view-title">Agent Health</h1>
        <button type="button" className="btn btn-primary" onClick={discover} disabled={busy !== null} data-testid="discover-clis">
          {busy ? 'Discovering…' : 'Discover CLIs (version only)'}
        </button>
      </div>
      <ResourceView res={res} label="Loading agent status…">
        {(a) => (
          <>
            <div className="banner banner-warn" data-testid="live-adapters">
              Live adapters <strong>DISABLED</strong> — {a.liveAdapters}. Fixture routing order: {a.fixtureOrder.join(' → ')}.{' '}
              {a.dispatchHalted && <span className="chip chip-danger chip-held">DISPATCH HALTED (budget)</span>}
            </div>
            <div className="grid">
              {a.providers.map((p) => (
                <Section
                  key={p.id}
                  testId={`provider-${p.id}`}
                  title={
                    <>
                      {p.id} <Tag tone="warn">{p.label}</Tag>
                    </>
                  }
                >
                  <div className="kv">
                    <span>Circuit</span>
                    <span>
                      <StateChip state={p.circuit.open ? 'OPEN' : 'CLOSED'} testId={`circuit-${p.id}`} /> {p.circuit.reason && <span className="small">{p.circuit.reason}</span>}
                    </span>
                    <span>Live adapter</span>
                    <span>
                      <span className="chip chip-muted">DISABLED</span>
                    </span>
                    {p.capability ? (
                      <>
                        <span>CLI</span>
                        <span>
                          {p.capability.installed} {p.capability.version && <span className="mono">({p.capability.version})</span>}
                        </span>
                        <span>Path</span>
                        <span className="mono small break">{p.capability.path ?? '—'}</span>
                        <span>Auth / billing</span>
                        <span>
                          {p.capability.authStatus} / {p.capability.billingEligibility}
                        </span>
                        <span>Evidence</span>
                        <span className="small">
                          {p.capability.evidence} ({fmtTime(p.capability.evidenceAt)})
                        </span>
                      </>
                    ) : (
                      <>
                        <span>CLI</span>
                        <span className="muted">not discovered yet</span>
                      </>
                    )}
                  </div>
                </Section>
              ))}
            </div>
          </>
        )}
      </ResourceView>
    </div>
  );
}

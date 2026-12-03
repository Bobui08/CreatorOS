import { useState, type FormEvent, type ReactNode } from 'react';
import { api, chPath } from '../api.ts';
import type { Channel, Platform } from '../types.ts';
import { PLATFORMS } from '../types.ts';
import { ResourceView, Section, StateChip, Tag, short, useAction, useApp, type Resource } from '../ui.tsx';

interface AccountRow {
  enabled: boolean;
  id: string;
  displayName: string;
}
interface FormState {
  id: string;
  name: string;
  handle: string;
  locale: string;
  targetGeo: string;
  targetAge: string;
  niche: string;
  timezone: string;
  displayZones: string;
  voice: string;
  palette: string;
  pillars: string;
  rightsPolicy: string;
  disclosurePolicy: string;
  bannedClaims: string;
  accounts: Record<Platform, AccountRow>;
}

const EMPTY: FormState = {
  id: '', name: '', handle: '', locale: 'en-US', targetGeo: '', targetAge: '', niche: '', timezone: 'America/New_York', displayZones: 'UTC',
  voice: '', palette: '', pillars: '', rightsPolicy: '', disclosurePolicy: '', bannedClaims: '',
  accounts: { youtube: { enabled: false, id: '', displayName: '' }, facebook: { enabled: false, id: '', displayName: '' }, tiktok: { enabled: false, id: '', displayName: '' } },
};

/** Copy of the WORK_REWIRED pilot profile from packages/testing (not imported: no test code in the bundle). */
const SAMPLE: FormState = {
  id: 'work-rewired',
  name: 'Work Rewired',
  handle: '@WorkRewiredMedia',
  locale: 'en-US',
  targetGeo: 'US',
  targetAge: '25-44 (intent, not guaranteed)',
  niche: 'AI Tools & Automation for creators/productivity',
  timezone: 'America/New_York',
  displayZones: 'Asia/Ho_Chi_Minh, UTC',
  voice: 'Practical, evidence-first, no hype; real experiments only',
  palette: '#0B0D10, #C6FF3D, #F2F2F2',
  pillars: 'free-local-ai, workflow-automation, tool-comparisons, real-experiments',
  rightsPolicy: 'Own footage/screens only; licensed assets with recorded provenance',
  disclosurePolicy: 'Always disclose AI assistance and affiliate links',
  bannedClaims: 'guaranteed income, fake results',
  accounts: {
    youtube: { enabled: true, id: 'wr-youtube', displayName: 'Work Rewired (YouTube, UNVERIFIED)' },
    facebook: { enabled: true, id: 'wr-facebook', displayName: 'Work Rewired (Facebook, UNVERIFIED)' },
    tiktok: { enabled: true, id: 'wr-tiktok', displayName: 'Work Rewired (TikTok, UNVERIFIED)' },
  },
};

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const nullable = (s: string) => (s.trim() ? s.trim() : null);

function toBody(f: FormState) {
  return {
    channel: {
      id: f.id.trim(), name: f.name.trim(), handle: nullable(f.handle), locale: f.locale.trim(), targetGeo: f.targetGeo.trim(), targetAge: nullable(f.targetAge),
      niche: f.niche.trim(), timezone: f.timezone.trim(), displayZones: list(f.displayZones),
    },
    brand: { voice: f.voice, palette: list(f.palette), pillars: list(f.pillars), rightsPolicy: f.rightsPolicy, disclosurePolicy: f.disclosurePolicy, bannedClaims: list(f.bannedClaims) },
    accounts: PLATFORMS.filter((p) => f.accounts[p].enabled).map((p) => ({ id: f.accounts[p].id.trim(), platform: p, displayName: f.accounts[p].displayName.trim() })),
  };
}

export function ChannelsView({ channels, onCreated }: { channels: Resource<Channel[]>; onCreated: (id: string) => void }) {
  const { confirm, notify } = useApp();
  const { busy, run } = useAction();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [open, setOpen] = useState(false);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setAcc = (p: Platform, patch: Partial<AccountRow>) => setForm((f) => ({ ...f, accounts: { ...f.accounts, [p]: { ...f.accounts[p], ...patch } } }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run('create channel', () => api.post<Channel>('/api/channels', toBody(form)));
    if (r) {
      notify(`Channel "${r.name}" created (${r.accounts.length} UNVERIFIED account(s)).`);
      setForm(EMPTY);
      setOpen(false);
      onCreated(r.id);
    }
  };
  const togglePause = async (c: Channel) => {
    if (!c.paused) {
      const ok = await confirm({ title: `Pause channel "${c.name}"?`, body: <p>No new jobs for this channel are claimed until it is unpaused.</p>, confirmLabel: 'Pause channel' });
      if (!ok.ok) return;
    }
    await run(`${c.paused ? 'unpause' : 'pause'} channel ${c.id}`, () => api.post(chPath(c.id, '/pause'), { paused: !c.paused }));
  };

  return (
    <div className="view" data-testid="view-channels">
      <div className="view-head">
        <h1 className="view-title">Channels</h1>
        <button type="button" className="btn btn-primary" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="toggle-create-channel">
          {open ? 'Close form' : 'New channel'}
        </button>
      </div>

      {open && (
        <Section
          title="Create channel"
          testId="create-channel"
          actions={
            <>
              <button type="button" className="btn btn-small" onClick={() => setForm(SAMPLE)} data-testid="fill-sample">
                Fill sample
              </button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setForm(EMPTY)}>
                Clear
              </button>
            </>
          }
        >
          <form onSubmit={submit} className="form">
            <fieldset>
              <legend>Channel</legend>
              <div className="form-grid">
                <Field label="Id" hint="lowercase: a-z 0-9 _ -">
                  <input value={form.id} onChange={(e) => set('id', e.target.value)} required pattern="[a-z0-9][a-z0-9_\-]{0,63}" data-testid="ch-id" />
                </Field>
                <Field label="Name">
                  <input value={form.name} onChange={(e) => set('name', e.target.value)} required maxLength={120} data-testid="ch-name" />
                </Field>
                <Field label="Handle" hint="optional">
                  <input value={form.handle} onChange={(e) => set('handle', e.target.value)} maxLength={64} />
                </Field>
                <Field label="Locale" hint="e.g. en-US">
                  <input value={form.locale} onChange={(e) => set('locale', e.target.value)} required pattern="[a-z]{2}(-[A-Z]{2})?" />
                </Field>
                <Field label="Target geo">
                  <input value={form.targetGeo} onChange={(e) => set('targetGeo', e.target.value)} maxLength={32} />
                </Field>
                <Field label="Target age" hint="optional">
                  <input value={form.targetAge} onChange={(e) => set('targetAge', e.target.value)} maxLength={32} />
                </Field>
                <Field label="Niche" wide>
                  <input value={form.niche} onChange={(e) => set('niche', e.target.value)} required maxLength={200} />
                </Field>
                <Field label="Timezone" hint="IANA, e.g. America/New_York">
                  <input value={form.timezone} onChange={(e) => set('timezone', e.target.value)} required />
                </Field>
                <Field label="Display zones" hint="comma-separated, max 4">
                  <input value={form.displayZones} onChange={(e) => set('displayZones', e.target.value)} />
                </Field>
              </div>
            </fieldset>
            <fieldset>
              <legend>Brand profile</legend>
              <div className="form-grid">
                <Field label="Voice" wide>
                  <textarea value={form.voice} onChange={(e) => set('voice', e.target.value)} maxLength={500} rows={2} />
                </Field>
                <Field label="Palette" hint="comma-separated #RRGGBB">
                  <input value={form.palette} onChange={(e) => set('palette', e.target.value)} />
                </Field>
                <Field label="Pillars" hint="comma-separated, 1–12 (required)">
                  <input value={form.pillars} onChange={(e) => set('pillars', e.target.value)} required />
                </Field>
                <Field label="Rights policy" wide>
                  <textarea value={form.rightsPolicy} onChange={(e) => set('rightsPolicy', e.target.value)} maxLength={500} rows={2} />
                </Field>
                <Field label="Disclosure policy" wide>
                  <textarea value={form.disclosurePolicy} onChange={(e) => set('disclosurePolicy', e.target.value)} maxLength={500} rows={2} />
                </Field>
                <Field label="Banned claims" hint="comma-separated" wide>
                  <input value={form.bannedClaims} onChange={(e) => set('bannedClaims', e.target.value)} />
                </Field>
              </div>
            </fieldset>
            <fieldset>
              <legend>
                Accounts <Tag tone="warn">UNVERIFIED</Tag>
              </legend>
              <p className="muted small">Owner-declared placeholders only. No real platform binding exists in A1. At least one account is needed to generate a fixture plan.</p>
              {PLATFORMS.map((p) => (
                <div key={p} className="account-row">
                  <label className="check">
                    <input type="checkbox" checked={form.accounts[p].enabled} onChange={(e) => setAcc(p, { enabled: e.target.checked })} data-testid={`acc-${p}-enabled`} />
                    <span>{p}</span>
                  </label>
                  <input aria-label={`${p} account id`} placeholder="account id" value={form.accounts[p].id} disabled={!form.accounts[p].enabled} required={form.accounts[p].enabled} pattern="[a-z0-9][a-z0-9_\-]{0,63}" onChange={(e) => setAcc(p, { id: e.target.value })} />
                  <input aria-label={`${p} display name`} placeholder="display name" value={form.accounts[p].displayName} disabled={!form.accounts[p].enabled} required={form.accounts[p].enabled} maxLength={120} onChange={(e) => setAcc(p, { displayName: e.target.value })} />
                </div>
              ))}
            </fieldset>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy !== null} data-testid="create-channel-submit">
                {busy ? 'Creating…' : 'Create channel'}
              </button>
            </div>
          </form>
        </Section>
      )}

      <ResourceView res={channels} label="Loading channels…" isEmpty={(d) => d.length === 0} emptyText="No channels yet. Use “New channel” (or “Fill sample”) to create one.">
        {(list_) => (
          <div className="grid">
            {list_.map((c) => (
              <Section
                key={c.id}
                testId={`channel-${c.id}`}
                title={
                  <>
                    {c.name} {c.paused ? <StateChip state="PAUSED" /> : <StateChip state={c.status} />}
                  </>
                }
                actions={
                  <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => togglePause(c)} data-testid={`channel-pause-${c.id}`}>
                    {c.paused ? 'Unpause' : 'Pause'}
                  </button>
                }
              >
                <div className="kv">
                  <span>Id</span>
                  <span className="mono">{c.id}</span>
                  <span>Handle</span>
                  <span>{c.handle ?? '—'}</span>
                  <span>Locale / geo</span>
                  <span>
                    {c.locale} / {c.targetGeo || '—'}
                  </span>
                  <span>Niche</span>
                  <span>{c.niche}</span>
                  <span>Timezone</span>
                  <span>
                    {c.timezone} {c.displayZones.length > 0 && <span className="muted">(display: {c.displayZones.join(', ')})</span>}
                  </span>
                  <span>Brand</span>
                  <span>
                    r{c.brand.revision} · <span className="mono">{short(c.brand.digest)}</span> · pillars: {c.brand.profile.pillars.join(', ')}
                  </span>
                </div>
                <h3 className="sub">Accounts</h3>
                {c.accounts.length === 0 ? (
                  <p className="muted">No accounts. Fixture plans need at least one.</p>
                ) : (
                  <ul className="plain-list">
                    {c.accounts.map((a) => (
                      <li key={a.id} data-testid={`account-${a.id}`}>
                        <strong>{a.platform}</strong> {a.displayName} <span className="mono muted">({a.id})</span> <Tag tone="warn">{a.verification}</Tag>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            ))}
          </div>
        )}
      </ResourceView>
    </div>
  );
}

function Field({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`field${wide ? ' field-wide' : ''}`}>
      <span>
        {label} {hint && <em className="muted">{hint}</em>}
      </span>
      {children}
    </label>
  );
}

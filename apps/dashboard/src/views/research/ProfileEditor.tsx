import { useEffect, useState } from 'react';
import { api, chPath } from '../../api.ts';
import { ErrorBox, Loading, Section, fmtTime, useAction, useApp, useResource } from '../../ui.tsx';
import { Note } from './common.tsx';

interface ProfileBody { targetMarkets: string[]; ageBands: string[]; pillars: string[]; [k: string]: unknown }
interface StoredProfile { revision: number; body: ProfileBody; digest: string; dataClass: 'FIXTURE' | 'REAL'; createdAt: string }
interface ProfileResponse { profile: StoredProfile | null; revisions: { revision: number; createdAt: string }[] }

/**
 * Owner research-profile editor. The body is edited as JSON and validated by the server (strict schema); every save
 * creates a new immutable revision. Age bands stay HYPOTHESIS (enforced server-side).
 */
export function ProfileEditor({ channelId }: { channelId: string }) {
  const { notify } = useApp();
  const { busy, run } = useAction();
  const res = useResource<ProfileResponse>(chPath(channelId, '/research/profile'));
  const prof = res.data?.profile ?? null;
  const [text, setText] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  useEffect(() => {
    setText(prof ? JSON.stringify(prof.body, null, 2) : '');
    setParseError(null);
  }, [prof?.revision, prof?.digest]);

  const save = async () => {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch (e) {
      setParseError(`Not valid JSON: ${(e as Error).message}`.slice(0, 200));
      return;
    }
    setParseError(null);
    const r = await run('profile save', () => api.put<StoredProfile>(chPath(channelId, '/research/profile'), { body, dataClass: prof?.dataClass ?? 'REAL' }));
    if (r) {
      notify(`Research profile saved as revision ${r.revision}. Re-run score and export to apply it.`);
      res.reload();
    }
  };

  return (
    <Section title="Research profile" testId="research-profile">
      {res.error && <ErrorBox error={res.error} onRetry={res.reload} />}
      {!res.data ? (
        !res.error && <Loading label="Loading profile…" />
      ) : (
        <div className="stack">
          <Note testId="research-profile-note">
            {prof
              ? `Revision ${prof.revision} (${prof.dataClass}), saved ${fmtTime(prof.createdAt)}. Target markets: ${prof.body.targetMarkets.join(', ')}. Age bands ${prof.body.ageBands.join(', ') || '—'} are hypotheses, never measured from public metrics.`
              : 'No research profile yet. Paste a profile body (JSON) and save; the server validates every field.'}
          </Note>
          <label className="field">
            <span>Profile body (JSON)</span>
            <textarea className="mono" rows={14} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} data-testid="research-profile-json" />
          </label>
          {parseError && (
            <div className="banner banner-warn" role="alert" data-testid="research-profile-error">
              {parseError}
            </div>
          )}
          <div>
            <button type="button" className="btn btn-primary" disabled={busy !== null || !text.trim()} onClick={() => void save()} data-testid="research-profile-save">
              Save as new revision
            </button>
          </div>
        </div>
      )}
    </Section>
  );
}

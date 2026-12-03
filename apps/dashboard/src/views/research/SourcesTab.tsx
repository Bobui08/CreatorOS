import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { api, chPath, seg } from '../../api.ts';
import { IMPORT_SCHEMAS, RESEARCH_SOURCE_IDS, TREND_PROPERTIES, type CommitResponse, type ImportPreviewResponse, type ImportReceipt, type ImportSchemaId, type SourcesResponse } from '../../research-types.ts';
import { ErrorBox, Loading, Section, fmtTime, short, useAction, useApp, useResource } from '../../ui.tsx';
import { RChip, REmpty, Unavailable } from './common.tsx';

const MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_SOURCE: Record<ImportSchemaId, string> = {
  'wr.trends-csv/1': 'google-trends',
  'wr.youtube-videos/1': 'youtube',
  'wr.youtube-channels/1': 'youtube',
  'wr.evidence/1': 'manual',
};
const SCHEMA_LABEL: Record<ImportSchemaId, string> = {
  'wr.trends-csv/1': 'Google Trends CSV export',
  'wr.youtube-channels/1': 'YouTube channel snapshots (import first)',
  'wr.youtube-videos/1': 'YouTube video snapshots',
  'wr.evidence/1': 'Evidence rows',
};

const localNow = () => {
  const d = new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

/** Read a file as base64 (bytes preserved exactly, BOM included, so the server's sha256/duplicate check matches the file). */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error ?? new Error('could not read file'));
    r.onload = () => {
      const s = String(r.result ?? '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : '');
    };
    r.readAsDataURL(file);
  });
}

export function SourcesTab({ channelId }: { channelId: string }) {
  const sources = useResource<SourcesResponse>(chPath(channelId, '/research/sources'));
  return (
    <div className="stack">
      <Section title="Source capability matrix" testId="research-sources" actions={<button type="button" className="btn btn-small" onClick={sources.reload}>Refresh</button>}>
        {sources.error && <ErrorBox error={sources.error} onRetry={sources.reload} />}
        {!sources.data ? (
          !sources.error && <Loading label="Loading sources…" />
        ) : (
          <>
            <p className="muted small">
              Public read (allowlisted read-only endpoints): <strong>{sources.data.publicReadEnabled ? 'enabled' : 'disabled'}</strong> — shown read-only; the owner changes it from the CLI.
            </p>
            <div className="table-wrap">
              <table data-testid="research-sources-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Method</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th>Cost</th>
                    <th>Automated</th>
                    <th>Evidence</th>
                    <th>Last check</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.data.sources.map((x) => (
                    <tr key={x.sourceId}>
                      <td>
                        <strong>{x.label}</strong>
                        <div className="mono muted small">{x.sourceId}</div>
                      </td>
                      <td className="small">{x.method}</td>
                      <td>
                        <RChip value={x.status} />
                      </td>
                      <td className="small r-wrap">{x.statusReason}</td>
                      <td className="small">{x.cost}</td>
                      <td className="small">{x.automated ? 'yes' : 'no (manual)'}</td>
                      <td>{x.evidenceCount}</td>
                      <td className="small">
                        {x.lastCheck ? (
                          <>
                            <RChip value={x.lastCheck.status} /> {fmtTime(x.lastCheck.checked_at)}
                            <div className="muted">{x.lastCheck.reason}</div>
                          </>
                        ) : (
                          <span className="muted">never checked</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>
      <ImportForm channelId={channelId} />
      <ImportsHistory channelId={channelId} />
    </div>
  );
}

function ImportForm({ channelId }: { channelId: string }) {
  const { confirm, notify, reportError } = useApp();
  const { busy, run } = useAction();
  const [schemaId, setSchemaId] = useState<ImportSchemaId>('wr.trends-csv/1');
  const [sourceId, setSourceId] = useState<string>(DEFAULT_SOURCE['wr.trends-csv/1']);
  const [partialPolicy, setPartialPolicy] = useState<'REJECT_BATCH' | 'VALID_ROWS_ONLY'>('REJECT_BATCH');
  const [geo, setGeo] = useState('US');
  const [property, setProperty] = useState<string>('youtube');
  const [category, setCategory] = useState('');
  const [retrievedAt, setRetrievedAt] = useState(localNow);
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [commitNote, setCommitNote] = useState<string | null>(null);
  const isTrends = schemaId === 'wr.trends-csv/1';

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    setPreview(null);
    setCommitNote(null);
    if (f && f.size > MAX_BYTES) {
      setFile(null);
      setFileError(`File is ${(f.size / 1048576).toFixed(2)} MiB; the limit is 2 MiB.`);
      e.target.value = '';
      return;
    }
    setFileError(null);
    setFile(f);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    let content: string;
    try {
      content = await readBase64(file);
    } catch (err) {
      reportError(err, 'read import file');
      return;
    }
    const body: Record<string, unknown> = { schemaId, sourceId, content, encoding: 'base64', partialPolicy, label: label.trim() || file.name.slice(0, 120) };
    if (isTrends) {
      const t = new Date(retrievedAt);
      const meta: Record<string, string> = { geo: geo.trim().toUpperCase(), property };
      if (category.trim()) meta.category = category.trim();
      if (!Number.isNaN(t.getTime())) meta.retrievedAt = t.toISOString();
      body.meta = meta;
    }
    setCommitNote(null);
    const r = await run('import preview', () => api.post<ImportPreviewResponse>(chPath(channelId, '/research/imports/preview'), body));
    if (r) setPreview(r);
  };

  const commit = async (rec: ImportReceipt) => {
    const c = await confirm({
      title: `Commit import ${rec.importId}?`,
      confirmLabel: 'Commit import',
      body: (
        <div>
          <ul className="plain-list">
            <li>Schema: <span className="mono">{rec.schemaId}</span> · source {rec.sourceId}</li>
            <li>Rows: {rec.rowsValid} valid of {rec.rowsTotal} ({rec.rowsRejected} rejected) · policy {rec.partialPolicy}</li>
            <li>sha256 <span className="mono">{short(rec.contentSha256, 16)}</span>{rec.duplicateOf ? ` · identical to committed import ${rec.duplicateOf}` : ''}</li>
          </ul>
          <p className="muted small">A research job records these rows as evidence/observations. Research only — no plan, approval or publishing change.</p>
        </div>
      ),
    });
    if (!c.ok) return;
    const r = await run('import commit', () => api.post<CommitResponse>(chPath(channelId, `/research/imports/${seg(rec.importId)}/commit`), {}));
    if (r) {
      setPreview((p) => (p ? { ...p, receipt: r.receipt } : p));
      setCommitNote(`${r.note}${r.job ? ` (job ${r.job.id}: ${r.job.state})` : ''}`);
      notify(`Import ${r.receipt.importId}: ${r.note}`);
    }
  };

  const rec = preview?.receipt;
  return (
    <Section title="Import a file" testId="research-import">
      <form className="r-form" onSubmit={submit} data-testid="research-import-form">
        <label className="field">
          <span>Schema</span>
          <select
            value={schemaId}
            onChange={(e) => {
              const v = e.target.value as ImportSchemaId;
              setSchemaId(v);
              setSourceId(DEFAULT_SOURCE[v]);
              setPreview(null);
            }}
            data-testid="research-import-schema"
          >
            {IMPORT_SCHEMAS.map((s) => (
              <option key={s} value={s}>
                {SCHEMA_LABEL[s]} ({s})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Source</span>
          <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} data-testid="research-import-source">
            {RESEARCH_SOURCE_IDS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>File (max 2 MiB)</span>
          <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={onFile} data-testid="research-import-file" />
          {fileError && <em className="r-error-text" role="alert">{fileError}</em>}
        </label>
        <label className="field">
          <span>Partial rows</span>
          <select value={partialPolicy} onChange={(e) => setPartialPolicy(e.target.value as 'REJECT_BATCH' | 'VALID_ROWS_ONLY')} data-testid="research-import-policy">
            <option value="REJECT_BATCH">Reject the whole batch if any row fails</option>
            <option value="VALID_ROWS_ONLY">Keep valid rows only</option>
          </select>
        </label>
        <label className="field">
          <span>Label (optional)</span>
          <input type="text" maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} data-testid="research-import-label" />
        </label>
        {isTrends && (
          <fieldset className="r-fieldset" data-testid="research-import-trends-meta">
            <legend>Google Trends export details (never guessed)</legend>
            <label className="field">
              <span>Geo</span>
              <input type="text" maxLength={8} value={geo} onChange={(e) => setGeo(e.target.value)} data-testid="research-import-geo" />
            </label>
            <label className="field">
              <span>Property</span>
              <select value={property} onChange={(e) => setProperty(e.target.value)} data-testid="research-import-property">
                {TREND_PROPERTIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Category (blank = from file)</span>
              <input type="text" maxLength={120} value={category} onChange={(e) => setCategory(e.target.value)} data-testid="research-import-category" />
            </label>
            <label className="field">
              <span>Retrieved at (your local time)</span>
              <input type="datetime-local" value={retrievedAt} onChange={(e) => setRetrievedAt(e.target.value)} data-testid="research-import-retrieved" />
            </label>
          </fieldset>
        )}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={!file || busy !== null} data-testid="research-import-preview-btn">
            {busy === 'import preview' ? 'Previewing…' : 'Preview'}
          </button>
        </div>
      </form>

      {rec && preview && (
        <div className="r-receipt" data-testid="research-import-receipt">
          <h3 className="sub">
            Receipt <RChip value={rec.status} testId="research-import-status" />
          </h3>
          <div className="kv">
            <span>Import</span>
            <span className="mono break">{rec.importId}</span>
            <span>Rows</span>
            <span>
              {rec.rowsTotal} total · {rec.rowsValid} valid · {rec.rowsRejected} rejected
            </span>
            <span>sha256</span>
            <span className="mono">{short(rec.contentSha256, 16)}</span>
            <span>Bytes</span>
            <span>{rec.bytes.toLocaleString()}</span>
            <span>Duplicate of</span>
            <span>{rec.duplicateOf ? <span className="mono">{rec.duplicateOf}</span> : 'none'}</span>
            {rec.reason && (
              <>
                <span>Reason</span>
                <span>{rec.reason}</span>
              </>
            )}
          </div>
          {rec.errors.length > 0 ? (
            <>
              <h3 className="sub">Row errors ({rec.errors.length})</h3>
              <div className="table-wrap r-scroll">
                <table data-testid="research-import-errors">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Column</th>
                      <th>Code</th>
                      <th>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rec.errors.map((er, i) => (
                      <tr key={i}>
                        <td>{er.row < 0 ? 'cross-check' : er.row}</td>
                        <td className="mono small">{er.column ?? '—'}</td>
                        <td className="mono small">{er.code}</td>
                        <td className="small r-wrap">{er.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="muted small">No row errors.</p>
          )}
          <h3 className="sub">Sample of parsed rows ({Math.min(20, preview.sample.length)})</h3>
          {preview.sample.length === 0 ? (
            <REmpty>No valid rows parsed. Check the schema, the file and (for trends) geo/property/category/retrievedAt.</REmpty>
          ) : (
            <pre className="r-pre" data-testid="research-import-sample">
              {preview.sample
                .slice(0, 20)
                .map((r) => JSON.stringify(r))
                .join('\n')}
            </pre>
          )}
          {rec.partialPolicy === 'REJECT_BATCH' && rec.errors.length > 0 && rec.status === 'PREVIEWED' && (
            <p className="r-error-text small">With “reject the whole batch”, committing this file will be rejected. Fix the file or choose “keep valid rows only” and preview again.</p>
          )}
          {rec.status === 'PREVIEWED' && (
            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => commit(rec)} data-testid="research-import-commit-btn">
              Commit import…
            </button>
          )}
          {commitNote && (
            <div className="banner banner-ok" data-testid="research-import-commit-note">
              {commitNote}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function ImportsHistory({ channelId }: { channelId: string }) {
  const [fast, setFast] = useState(false);
  const imports = useResource<ImportReceipt[]>(chPath(channelId, '/research/imports'), { pollMs: fast ? 2000 : undefined });
  const pending = (imports.data ?? []).some((i) => i.status === 'COMMIT_QUEUED');
  useEffect(() => setFast(pending), [pending]);
  return (
    <Section
      title="Imports history"
      testId="research-imports"
      actions={
        <>
          {pending && <span className="muted small">commit in progress — refreshing</span>}
          <button type="button" className="btn btn-small" onClick={imports.reload} data-testid="research-imports-refresh">
            Refresh
          </button>
        </>
      }
    >
      {imports.error && <ErrorBox error={imports.error} onRetry={imports.reload} />}
      {!imports.data ? (
        !imports.error && <Loading label="Loading imports…" />
      ) : imports.data.length === 0 ? (
        <REmpty>No imports yet. Import a Google Trends CSV, or YouTube channel snapshots followed by video snapshots.</REmpty>
      ) : (
        <div className="table-wrap">
          <table data-testid="research-imports-table">
            <thead>
              <tr>
                <th>Import</th>
                <th>Status</th>
                <th>Reason</th>
                <th>Rows</th>
                <th>Added</th>
                <th>sha256</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {imports.data.map((i) => (
                <tr key={i.importId} data-testid={`research-import-row-${i.importId}`}>
                  <td>
                    <span className="mono small">{i.schemaId}</span>
                    <div className="muted small">
                      {i.sourceId}
                      {i.meta.label ? ` · ${i.meta.label}` : ''}
                    </div>
                    <div className="mono muted small">{short(i.importId, 22)}</div>
                  </td>
                  <td>
                    <RChip value={i.status} />
                  </td>
                  <td className="small r-wrap">{i.reason ?? (i.duplicateOf ? `duplicate of ${i.duplicateOf}` : '—')}</td>
                  <td className="small">
                    {i.rowsValid}/{i.rowsTotal} valid
                    {i.errors.length > 0 && <div className="muted">{i.errors.length} error(s)</div>}
                  </td>
                  <td className="small">{i.observationsAdded === null ? (i.status === 'COMMITTED' ? <Unavailable reason="not recorded" /> : '—') : i.observationsAdded}</td>
                  <td className="mono small">{short(i.contentSha256, 10)}</td>
                  <td className="small">{fmtTime(i.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

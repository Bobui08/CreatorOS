import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AppError } from '@wr/contracts';
import type { Principal } from '@wr/core';
import type { AppService, EngineFactory } from '@wr/service';

export const PRODUCTION_USAGE = `Production (A4; owner key; SIMULATION / NO LIVE PUBLISHING; LIVE agents disabled; nothing here publishes):
  wr production doctor [--engine lumreels|fake]            engine checks (NOT_AVAILABLE until engine-lumreels.ts exists)
  wr production pilot <ch> on|off                          flag an account-less channel as an isolated pilot
  wr production profile <ch> [--file <wr.creative-profile/1 json>]   show / set (owner, revision must increase) the channel creative profile
  wr production receipt add <ch> --file <json> | receipt list <ch>   asset/rights receipts (append-only)
  wr production rights event <ch> --file <json> | rights list <ch>    revoke/supersede/expire a receipt (append-only, owner)
     json: {eventId, targetReceiptId, action: REVOKE|SUPERSEDE|EXPIRE, effectiveAt: ISO-UTC, replacementReceiptId?, reason}
  wr production render-lock [clear --yes --note "..."]   show / clear (after manual verification) render ownership
  wr production request <ch> --file <wr.production-request/1 json>
  wr production start <ch> <requestId> [--run --engine lumreels|fake]  enqueue stage jobs (owner); --run drains them here
  wr production run [--engine lumreels|fake] [--max-steps N]          execute queued production stage jobs in this process
  wr production status <ch> [<requestId>] | inspect <ch> <requestId> | receipts <ch> <requestId>
  wr production cancel <ch> <requestId> | retry <ch> <requestId> [--run] | redo <ch> <requestId> <STAGE>
  wr production review <ch> <requestId> <masterArtifactId> PASS|FAIL --notes "..."   human playback review
  --engine fake [--fixture-mp4 <file>] uses the FIXTURE engine (no real render; master labelled FIXTURE).
  Engine: --engine lumreels loads packages/production/src/engine-lumreels.ts (createLumReelsEngine) with
  --lumreels <dir> or $WR_LUMREELS_ROOT, --python <exe> or $LUMREELS_PYTHON, --expected-head <sha>.`;

type Show = (v: unknown, human?: (v: never) => string) => void;
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LUMREELS_ENGINE_MODULE = path.resolve(HERE, '..', '..', '..', 'packages', 'production', 'src', 'engine-lumreels.ts');

/** Injectable engine factory selection. The native module is loaded lazily and only if it exists (lead-owned). */
export function engineFactoryFor(kind: string, flags: Record<string, string | true>, workDir: string): EngineFactory {
  if (kind === 'fake') {
    return async () => {
      const { FakeEngine } = await import('@wr/production');
      return new FakeEngine({ mp4Source: typeof flags['fixture-mp4'] === 'string' ? path.resolve(flags['fixture-mp4']) : undefined });
    };
  }
  if (kind !== 'lumreels') throw new AppError('VALIDATION_FAILED', `unknown engine ${kind} (lumreels|fake)`);
  return async () => {
    if (!fs.existsSync(LUMREELS_ENGINE_MODULE)) throw new AppError('NOT_IMPLEMENTED', 'ENGINE_NOT_AVAILABLE: packages/production/src/engine-lumreels.ts is not present in this build');
    const mod = (await import(pathToFileURL(LUMREELS_ENGINE_MODULE).href)) as { createLumReelsEngine?: (o: Record<string, unknown>) => unknown };
    if (typeof mod.createLumReelsEngine !== 'function') throw new AppError('NOT_IMPLEMENTED', 'ENGINE_NOT_AVAILABLE: engine-lumreels.ts does not export createLumReelsEngine(opts)');
    const root = typeof flags.lumreels === 'string' ? flags.lumreels : process.env.WR_LUMREELS_ROOT;
    if (!root) throw new AppError('VALIDATION_FAILED', 'set --lumreels <dir> or WR_LUMREELS_ROOT');
    // LumReelsEngineOptions (engine-lumreels.ts): root (read-only checkout), workDir (every scene/output inside it =
    // the production media root), python (isolated Kokoro venv), expectHead (pinned engine HEAD).
    return (await mod.createLumReelsEngine({
      root: path.resolve(root),
      workDir,
      expectHead: typeof flags['expected-head'] === 'string' ? flags['expected-head'] : undefined,
      python: typeof flags.python === 'string' ? flags.python : process.env.LUMREELS_PYTHON,
    })) as Awaited<ReturnType<EngineFactory>>;
  };
}

export async function productionCmd(
  svc: AppService, owner: Principal, ws: string, rest: string[], flags: Record<string, string | true>, show: Show, readJson: (f: string | true | undefined) => unknown,
): Promise<number> {
  const PR = svc.production;
  const need = (v: string | undefined, n: string): string => {
    if (!v) throw new AppError('VALIDATION_FAILED', `missing <${n}>\n\n${PRODUCTION_USAGE}`);
    return v;
  };
  const useEngine = () => PR.setEngineFactory(engineFactoryFor(typeof flags.engine === 'string' ? flags.engine : 'lumreels', flags, PR.mediaRoot));
  const runQueue = async () => {
    const worker = `cli-prod-${process.pid}`;
    const log: string[] = [];
    // R1 CR-A4-05: resolve a render orphaned by a dead worker before any retry (verified pid + start time only).
    const orphan = PR.reconcileOrphanRenders();
    if (orphan.action !== 'NONE') log.push(`render ownership: ${orphan.action} ${orphan.detail}`);
    for (let i = 0; i < Number(flags['max-steps'] ?? 50); i++) {
      const c = PR.claim(worker, 30 * 60_000);
      if (!c) break;
      const hb = setInterval(() => {
        try {
          PR.heartbeat(c, worker, 30 * 60_000);
        } catch {
          /* busy */
        }
      }, 60_000);
      try {
        log.push(`${c.s.ch}/${String(c.payload.requestId)} ${String(c.payload.stage)}#${c.fence} -> ${await PR.execute(c, worker)}`);
      } finally {
        clearInterval(hb);
      }
    }
    return log;
  };
  const [sub, a1, a2, a3, a4] = rest;
  switch (sub) {
    case 'doctor': {
      if (typeof flags.engine === 'string' || fs.existsSync(LUMREELS_ENGINE_MODULE)) {
        try {
          useEngine();
        } catch (e) {
          return show({ ok: false, status: 'NOT_AVAILABLE', detail: (e as Error).message }), 1;
        }
      }
      try {
        const d = await PR.doctor(owner);
        return show(d), d.ok ? 0 : 1;
      } catch (e) {
        return show({ ok: false, status: 'NOT_AVAILABLE', detail: (e as Error).message }), 1;
      }
    }
    case 'pilot': {
      const on = need(a2, 'on|off');
      if (on !== 'on' && on !== 'off') throw new AppError('VALIDATION_FAILED', 'pilot <ch> on|off');
      return show(PR.setPilotChannel(owner, ws, need(a1, 'ch'), on === 'on')), 0;
    }
    case 'profile': {
      const ch = need(a1, 'ch');
      if (typeof flags.file === 'string') return show(PR.setCreativeProfile(owner, ws, ch, readJson(flags.file))), 0;
      return show(PR.creativeProfileView(owner, ws, ch)), 0;
    }
    case 'receipt':
      if (a1 === 'add') return show(PR.addAssetReceipt(owner, ws, need(a2, 'ch'), readJson(flags.file))), 0;
      if (a1 === 'list') return show(PR.listAssetReceipts(owner, ws, need(a2, 'ch'))), 0;
      break;
    case 'rights':
      if (a1 === 'event') return show(PR.recordRightsEvent(owner, ws, need(a2, 'ch'), readJson(flags.file))), 0;
      if (a1 === 'list') return show(PR.listRightsEvents(owner, ws, need(a2, 'ch'))), 0;
      break;
    case 'render-lock':
      if (a1 === 'clear') return show(PR.clearRenderOwnership(owner, { confirm: flags.yes === true, note: typeof flags.note === 'string' ? flags.note : '' })), 0;
      return show({ lock: PR.renderLock() }), 0;
    case 'request':
      return show(PR.createRequest(owner, ws, need(a1, 'ch'), readJson(flags.file))), 0;
    case 'start': {
      const r = PR.start(owner, ws, need(a1, 'ch'), need(a2, 'requestId'));
      if (!flags.run) return show(r), 0;
      useEngine();
      const log = await runQueue();
      return show({ log, status: PR.status(owner, ws, a1!, a2!) }), 0;
    }
    case 'run': {
      useEngine();
      return show({ log: await runQueue() }), 0;
    }
    case 'status':
      return show(a2 ? PR.status(owner, ws, need(a1, 'ch'), a2) : PR.listRequests(owner, ws, need(a1, 'ch'))), 0;
    case 'inspect': {
      const ch = need(a1, 'ch');
      const id = need(a2, 'requestId');
      return show({ status: PR.status(owner, ws, ch, id), artifacts: PR.artifacts(owner, ws, ch, id) }), 0;
    }
    case 'receipts':
      return show(PR.receipts(owner, ws, need(a1, 'ch'), need(a2, 'requestId'))), 0;
    case 'cancel':
      return show(PR.cancel(owner, ws, need(a1, 'ch'), need(a2, 'requestId'))), 0;
    case 'retry': {
      const r = PR.retry(owner, ws, need(a1, 'ch'), need(a2, 'requestId'));
      if (!flags.run) return show(r), 0;
      useEngine();
      return show({ retried: r.retried, log: await runQueue(), status: PR.status(owner, ws, a1!, a2!) }), 0;
    }
    case 'redo':
      return show(PR.redo(owner, ws, need(a1, 'ch'), need(a2, 'requestId'), need(a3, 'STAGE'))), 0;
    case 'review': {
      const verdict = need(a4, 'PASS|FAIL');
      if (verdict !== 'PASS' && verdict !== 'FAIL') throw new AppError('VALIDATION_FAILED', 'verdict must be PASS or FAIL');
      return show(PR.recordHumanReview(owner, ws, need(a1, 'ch'), need(a2, 'requestId'), { artifactId: need(a3, 'masterArtifactId'), verdict, notes: typeof flags.notes === 'string' ? flags.notes : '' })), 0;
    }
  }
  throw new AppError('VALIDATION_FAILED', `unknown production command\n\n${PRODUCTION_USAGE}`);
}

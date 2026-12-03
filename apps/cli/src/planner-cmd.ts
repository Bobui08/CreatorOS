import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '@wr/contracts';
import type { Principal } from '@wr/core';
import { renderPlanCalendar } from '@wr/planner';
import type { AppService } from '@wr/service';

export const PLANNER_USAGE = `Monthly planner (A3; deterministic; owner key; AI strategy OFF by default, FIXTURE only — no live model):
  wr planner snapshot create <ch> <exportRunId> | snapshot list <ch> | snapshot show <ch> <snapshotId>
  wr planner propose <ch> --file <json {planId,snapshotId,startDate,days?,publishTime?,platforms,formats,capacity,strategy?:OFF|FIXTURE}>
  wr planner status <ch> <planId> | diff <ch> <planId> <fromVersion> <toVersion> | strategy-usage <ch>
  wr planner reject <ch> <planId> <version> --reason T
  wr planner calendar <ch> <planId> [--version N] [--out <file.md>]
  approve / revoke: wr plan approve <ch> <planId> <version> | wr plan revoke <ch> <authId>  (READY plans only)`;

type Show = (v: unknown, human?: (v: never) => string) => void;

export async function plannerCmd(
  svc: AppService, owner: Principal, ws: string, rest: string[], flags: Record<string, string | true>, show: Show, readJson: (f: string | true | undefined) => unknown,
): Promise<number> {
  const P = svc.planner;
  const need = (v: string | undefined, n: string): string => {
    if (!v) throw new AppError('VALIDATION_FAILED', `missing <${n}>\n\n${PLANNER_USAGE}`);
    return v;
  };
  const num = (v: string | undefined, n: string) => {
    const x = Number(need(v, n));
    if (!Number.isInteger(x) || x < 1) throw new AppError('VALIDATION_FAILED', `<${n}> must be a positive integer`);
    return x;
  };
  const [sub, a1, a2, a3, a4] = rest;
  switch (sub) {
    case 'snapshot': {
      const ch = need(a2, 'ch');
      if (a1 === 'create') return show(P.createSnapshot(owner, ws, ch, need(a3, 'exportRunId'))), 0;
      if (a1 === 'list') return show(P.listSnapshots(owner, ws, ch)), 0;
      if (a1 === 'show') {
        const r = P.getSnapshot(owner, ws, ch, need(a3, 'snapshotId'));
        return show({ meta: r.meta, candidates: r.export.candidates.length, unresolved: r.export.unresolved }), 0;
      }
      break;
    }
    case 'propose': {
      const r = await P.proposeMonthlyPlan(owner, ws, need(a1, 'ch'), readJson(flags.file));
      return show({ planId: r.plan.planId, version: r.plan.version, digest: r.plan.digest, readiness: r.plan.body.a3?.readiness, summary: r.summary, strategy: r.strategy }), 0;
    }
    case 'status':
      return show(svc.planStatus(owner, ws, need(a1, 'ch'), need(a2, 'planId'))), 0;
    case 'diff':
      return show(P.diff(owner, ws, need(a1, 'ch'), need(a2, 'planId'), num(a3, 'fromVersion'), num(a4, 'toVersion'))), 0;
    case 'reject':
      return show(P.rejectPlan(owner, ws, need(a1, 'ch'), need(a2, 'planId'), num(a3, 'version'), typeof flags.reason === 'string' ? flags.reason : need(undefined, 'reason'))), 0;
    case 'strategy-usage':
      return show(P.strategyUsage(owner, ws, need(a1, 'ch'))), 0;
    case 'calendar': {
      const ch = need(a1, 'ch');
      const planId = need(a2, 'planId');
      const plan = svc.getPlan(owner, ws, ch, planId, flags.version ? Number(flags.version) : undefined);
      const md = renderPlanCalendar(plan.body, { planId, version: plan.version });
      if (typeof flags.out === 'string') {
        fs.mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true });
        fs.writeFileSync(flags.out, md);
        return show({ written: flags.out, bytes: Buffer.byteLength(md) }), 0;
      }
      return show({ markdown: md }, ((v: { markdown: string }) => v.markdown) as never), 0;
    }
  }
  throw new AppError('VALIDATION_FAILED', `unknown planner command\n\n${PLANNER_USAGE}`);
}

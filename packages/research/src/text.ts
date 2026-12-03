/** Neutralize untrusted text for display/storage: strip control chars (keeps \t \n \r), cap length. It is never interpreted. */
export function inertText(s: string, max = 2000): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
}

const TOKEN_RE = /[a-z0-9]+/g;
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'your', 'you', 'i', 'is', 'it', 'this', 'that', 'how', 'my', 'vs', 'are', 'can', 'from', 'by', 'at', 'be', 'do', 'what', 'why', 'without']);
export function tokens(s: string): string[] {
  return (s.toLowerCase().match(TOKEN_RE) ?? []).filter((t) => !STOP.has(t));
}
/**
 * Deterministic near-duplicate heuristic (no embeddings, no paid API): max of word-set Jaccard and character-trigram
 * Jaccard on normalized text. 1 = identical, 0 = disjoint.
 */
export function similarity(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  const jac = (x: Set<string>, y: Set<string>) => {
    if (x.size === 0 && y.size === 0) return 1;
    let inter = 0;
    for (const v of x) if (y.has(v)) inter++;
    return inter / (x.size + y.size - inter);
  };
  const tri = (s: string) => {
    const n = ` ${tokens(s).join(' ')} `;
    const out = new Set<string>();
    for (let i = 0; i + 3 <= n.length; i++) out.add(n.slice(i, i + 3));
    return out;
  };
  return Math.round(Math.max(jac(ta, tb), jac(tri(a), tri(b))) * 1e6) / 1e6;
}

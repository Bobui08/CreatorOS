/**
 * A6 reusable creative standards (docs/wr-01/a6/CREATIVE_STANDARDS.md). A pilot brief that declares
 * `"extends": "wr.short-brief/2"` gets these rules first, then its own topic rules; briefs without `extends` (the Kokoro
 * V2 brief) keep their exact rules, so recorded approval digests stay reproducible.
 */
export const SHORT_BRIEF_STANDARD = 'wr.short-brief/2' as const;
export const CREATIVE_BRIEF_RULES_V2 = [
  'One primary target audience (brief.audience); write for that viewer only and state it in audienceHypothesis.',
  'Lead with the practical benefit for that viewer; technical specifications appear only as proof, never as the hook.',
  'Each shot shows an object, a screen or a result; avoid shots that are only words or only icons. At most 10 on-screen words per shot.',
  'Prefer real software demonstration (the recorded capture) and object-centric motion with a camera move that reveals something.',
  'Brand palette: black, white and lime first; other colours only as small accents.',
  'Every key claim is shown by the recorded capture or cites a fact; no invented numbers, quotes or trends.',
  'The CTA is one specific action the viewer can take right after watching; no growth or income promise.',
  'Write spoken numbers and identifiers as words in narration (the voice reads text literally).',
] as const;

export function briefRules(brief: { extends?: string; rules: string[] }): string[] {
  if (brief.extends === undefined) return brief.rules;
  if (brief.extends !== SHORT_BRIEF_STANDARD) throw new Error(`unknown brief standard ${brief.extends}`);
  return [...CREATIVE_BRIEF_RULES_V2, ...brief.rules];
}

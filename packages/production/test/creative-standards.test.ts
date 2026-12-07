import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { CREATIVE_BRIEF_RULES_V2, briefRules } from '../src/creative-standards.ts';

describe('A6 reusable creative standards', () => {
  it('prepends the standard rules for wr.short-brief/2 briefs, keeps legacy briefs exact, refuses unknown standards', () => {
    expect(briefRules({ extends: 'wr.short-brief/2', rules: ['topic rule'] })).toEqual([...CREATIVE_BRIEF_RULES_V2, 'topic rule']);
    const kokoro = JSON.parse(fs.readFileSync(new URL('../../../tests/production/pilot/kokoro-local-tts-v2/brief.json', import.meta.url), 'utf8'));
    expect(briefRules(kokoro)).toBe(kokoro.rules); // approved V2 digests stay reproducible
    expect(() => briefRules({ extends: 'wr.short-brief/9', rules: [] })).toThrow(/unknown brief standard/);
    // the standards are topic-free (S9): no product or pilot names
    expect(CREATIVE_BRIEF_RULES_V2.join(' ')).not.toMatch(/kokoro|af_heart|michael/i);
  });
});

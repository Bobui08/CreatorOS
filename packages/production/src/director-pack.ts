/**
 * A7 P1 + skill (amendment A4): the director pack. The queue has no interactive session, so the
 * `wr-professional-video-director` skill reaches the creative agent as short plain-English snippets (`pack/*.md`),
 * selected per request by format, beat role, the artefacts the brief actually lists and what the renderer can draw.
 *
 * Security: the pack folder sits under `.claude/`, which agents can write. Only files named in DIRECTOR_PACK_SHA256
 * are read, never through a link or outside the folder, and each must hash to its pinned value; anything else fails
 * closed. A pack edit is therefore a code change here (new pins, new digest, a new SCRIPT input).
 *
 * Budget: the selection is cut deterministically to DIRECTOR_PACK_BUDGET characters (priority order below), so the
 * whole agent input stays under the 24,000-character cap. The SCRIPT receipt records the version, digest and files.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, sha256Hex } from '@wr/contracts';

export const DIRECTOR_PACK_VERSION = 'wr-director-pack/1';
export const DIRECTOR_PACK_BUDGET = 6500;
export const DIRECTOR_PACK_DIR = fileURLToPath(new URL('../../../.claude/skills/wr-professional-video-director/pack/', import.meta.url));
/** Pinned sha256 of every pack file (LF line endings). Regenerate only with a reviewed pack edit. */
export const DIRECTOR_PACK_SHA256: Readonly<Record<string, string>> = Object.freeze({
  // @pins-start
  'assets-capture.md': 'd1ecdc439cd59b275a2ecc11e9de5b19ebb7106b6ff9204a393f33059776245f',
  'assets-generated.md': 'a38a34fdd04cdb74b646589e7aa6d98c72e14b138a537b3b85c2273f6dc6bd35',
  'assets-image.md': '8cee6d57eac28bee292b4825be7f0fb2c071345c5c398ad7cf5209a8c732da66',
  'core.md': 'c0391456478aea7ecc5cd4304f846958b9ce0a418e0e5ed6d91d3906768ee12e',
  'format-A.md': '71ec5e9c42df01ef760de07264dc504be553f7ee18f6afde6669583a0bcb6385',
  'format-B.md': 'f7dcb2f2ff460d072b53458dfa226325cda14358545d43833db3d74a4400014b',
  'format-E.md': 'e956aed903ede7943b194e7000d01304fd5876dd68fc7987d7856111a7682fdf',
  'format-F.md': '2796d56435639757e6f736fd321ef80c2f605acc6b277d6cc1455550692275dc',
  'mode-audience.md': '851ba19bb4c2593c8850628687ccaab5cfa67e1590cfe226fa399eb66517b40f',
  'mode-story.md': '584db8ec89da33696d0a0a529ea8a8d5ae5eeb245c234afd51e7b5132ecb6592',
  'native-composition.md': 'ce802c7f099c5e5b36177e984ef2f49ced4c47d9a39ca62c3eb260572be9d09f',
  'hero-code_swarm.md': '61acb2725b5b9b25054f4839b50a1df5de8fcec0b5a7b83c06eae99a516587af',
  'hero-code_to_motion.md': '315cef91412cfb86c80c3af416863556a9163d80791bd92c07d6db401e386e74',
  'hero-particle_assemble.md': '1f69f02d8654bc1822fbd5b05103cec6e8d63babb5e366729f958fdd73b9f2aa',
  'hero-wireframe_globe.md': '2a4beeabfa6e60ff91259d37d930eb82389ccb51f8fcc9864d5e3a2f646bb193',
  'primitive-checklist.md': '612e92e95188f6564c6d61369b9934bd69949bbffbb03c59ae01e9b6836e03ef',
  'primitive-code_view.md': 'd70bc38ce62986d93d66a7e330d1b4ca759f83a6ee29e0966807fc87f3527ffc',
  'primitive-data_chart.md': '72f8413d6c5a9382323fe5dd7c068904ca1611044371f49bb809b24136f3e195',
  'primitive-endcard.md': '35f681ebe6aa51812002ca2e68407804615a6faa61a06560c17d66a0b8d2c631',
  'primitive-hero.md': '77404c88d9220bcc0ae8591d5c93d5a566ff0af1e6351f5503076d0f2e199aba',
  'primitive-hook_result.md': '585911a2b541fd27ccbc61843ec8846e0288d739622054a4622bd165f3955fc0',
  'primitive-icon_scene.md': 'c2f92871a3816bc997405ba8d3480e2f529bd84549a075d2d89246ab18b6aab6',
  'primitive-image.md': '314ea55e96c37ead2b1d94bc8f35f8882a18ee26c6816d661b4ed3a81d30ba27',
  'primitive-kinetic.md': '524b2e891a3d927f3746a6abb1caaf53ca187877588c7a453af388bc63d12e3c',
  'primitive-receipt_card.md': 'ca3bcaa313b8dae0d38305511f94ff09e4f85575a9c609f42742cd1f9744cd05',
  'primitive-screen_capture.md': '2a33f4af5997f3ea9b1cc9e49153223683e36ad1820a4f0bc81f7f8b62cb71b1',
  'primitive-split.md': '00319ddf4e780abb3c2c975d008a041cdfb2943c220c7fd12ffabca168dd7774',
  'primitive-stat_counter.md': 'ad2af3b29393c6eabbe4839605f9d93893402da98f9dd07f64a70b46d6f63cef',
  'primitive-terminal_replay.md': '6d25b2754fef68cb4026046250827d908a3afd8df77488025eb44af582bcd455',
  'primitive-verdict_matrix.md': '7b26d53161470959d8154fd479a232f0ad157ffe7cc5875d42ba23ce42ab8f3f',
  'primitive-voice_compare.md': 'f8e58c7ccf06adbbd2b2df47547b958a17813507f1111769ce4a01e189c0608d',
  'role-catch.md': 'e7eac478c2be89c46bb10b2554ae17c76205c4718c076339ecfc4782b099d4b7',
  'role-close.md': '62fc97486ce894496d207c7ac067be71e797830afb6e77a4670001969a761e3e',
  'role-evidence.md': '574ca2e61e3ef7df0ed66eadca64148d2fd4ffefb66fed684ebf5be67b5970a9',
  'role-hook.md': 'acb87d57033fb93c09659a2fd33a1570a59fb453fc066c649e673d175a4c09c0',
  'role-setup.md': '8fd5c3b06fb49cbd14c6034c93da39bccbc92ba448b15751b2fdd816b240f88f',
  'role-verdict.md': '9d82ea47264b3f32bb631378e48d61d5b2e79685cffcbf0bf224ef56a0a7b906',
  'standards.md': 'b214ab78d8b93e43ff0b5f3090a09856ea8e446c82b6243d44c71781d5cfcf11',
  // @pins-end
});

export interface DirectorPackSelection { formatId?: 'A' | 'B' | 'E' | 'F' | undefined; mode?: 'ENGINEERING_BENCHMARK' | 'AUDIENCE_FIRST' | undefined; production?: 'STANDARD' | 'PROFESSIONAL' | undefined; artefactKinds: readonly string[]; demo: boolean }
export interface DirectorPack { version: string; digest: string; files: Array<{ name: string; sha256: string }>; text: string[]; chars: number; dropped: string[] }

const CAPTURE_KINDS = new Set(['DEMO_CAPTURE', 'SCREEN_RECORDING', 'RENDERED_ANIMATION', 'BEFORE_AFTER']);

/** The pack files a request needs, most important first (what is cut when over budget is the tail). */
export function packFileOrder(sel: DirectorPackSelection): string[] {
  const kinds = new Set(sel.artefactKinds);
  const capture = sel.demo || [...kinds].some((k) => CAPTURE_KINDS.has(k));
  const image = kinds.has('IMAGE');
  // A7: the owner standards (B4 review) always follow the core rules
  const out = ['core.md', 'standards.md'];
  // A7 Professional Mode: the native composition contract right after the rules (the page draws every frame)
  if (sel.production === 'PROFESSIONAL') out.push('native-composition.md');
  const audience = sel.mode === 'AUDIENCE_FIRST';
  // AUDIENCE_FIRST: the audience note replaces the format note (the formats teach engineering proof steps)
  // A7 CR-02: audience-first briefs also get the story structures, right after the audience note
  if (audience) out.push('mode-audience.md', 'mode-story.md');
  else if (sel.formatId) out.push(`format-${sel.formatId}.md`);
  out.push('role-hook.md', 'role-evidence.md');
  if (capture) out.push('assets-capture.md');
  if (image) out.push('assets-image.md');
  if (!capture && !image) out.push('assets-generated.md');
  // proof the renderer can draw from what is actually listed
  if (kinds.has('CODE_FILE')) out.push('primitive-code_view.md');
  if ([...kinds].some((k) => CAPTURE_KINDS.has(k))) out.push('primitive-screen_capture.md');
  if (image) out.push('primitive-image.md');
  if (sel.demo) out.push('primitive-voice_compare.md', 'primitive-terminal_replay.md');
  const heroes = sel.formatId === 'F' || kinds.has('CODE_FILE') ? ['code_swarm', 'code_to_motion', 'particle_assemble', 'wireframe_globe'] : ['particle_assemble', 'code_swarm', 'wireframe_globe', 'code_to_motion'];
  // AUDIENCE_FIRST: story roles, the payoff/close tools and real charts first; the particle heroes and the engineering
  // receipts come last, so they are what the budget cuts (B5 review: repeated particles, too many internal numbers)
  if (audience) {
    out.push('primitive-data_chart.md', 'role-setup.md', 'role-close.md', 'primitive-hook_result.md', 'primitive-split.md', 'primitive-endcard.md', 'primitive-kinetic.md', 'primitive-stat_counter.md');
    out.push('role-catch.md', 'primitive-icon_scene.md', 'primitive-checklist.md', 'primitive-hero.md', ...heroes.map((h) => `hero-${h}.md`), 'role-verdict.md', 'primitive-receipt_card.md', 'primitive-verdict_matrix.md');
    return out;
  }
  out.push('primitive-hero.md', ...heroes.map((h) => `hero-${h}.md`), 'primitive-stat_counter.md', 'primitive-data_chart.md', 'primitive-receipt_card.md', 'primitive-verdict_matrix.md');
  out.push('role-verdict.md', 'role-catch.md', 'role-setup.md', 'role-close.md');
  out.push('primitive-split.md', 'primitive-hook_result.md', 'primitive-icon_scene.md', 'primitive-kinetic.md', 'primitive-checklist.md', 'primitive-endcard.md');
  return out;
}

/** Read one pinned pack file (allowlisted name, regular file inside the folder, pinned hash) or throw. */
function readPinned(dir: string, name: string, pins: Readonly<Record<string, string>>): string {
  const pin = pins[name];
  if (!pin || !/^[a-z]+(?:-[A-Za-z_]+)?\.md$/.test(name)) throw new Error(`DIRECTOR_PACK_NOT_ALLOWED: ${name}`);
  const file = path.join(dir, name);
  let st: fs.Stats;
  try {
    st = fs.lstatSync(file);
  } catch {
    throw new Error(`DIRECTOR_PACK_MISSING: ${name}`);
  }
  if (st.isSymbolicLink() || !st.isFile() || path.dirname(fs.realpathSync(file)) !== fs.realpathSync(dir)) throw new Error(`DIRECTOR_PACK_NOT_A_FILE: ${name}`);
  // hashed with LF line endings, so a CRLF checkout (core.autocrlf) still matches its pin
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (crypto.createHash('sha256').update(text, 'utf8').digest('hex') !== pin) throw new Error(`DIRECTOR_PACK_PIN_MISMATCH: ${name}`);
  return text.trim();
}

/** Select, verify and budget the pack for one request. Deterministic for the same selection and pinned files. */
export function directorPack(sel: DirectorPackSelection, opts: { dir?: string; pins?: Readonly<Record<string, string>>; budget?: number } = {}): DirectorPack {
  const dir = opts.dir ?? DIRECTOR_PACK_DIR, pins = opts.pins ?? DIRECTOR_PACK_SHA256, budget = opts.budget ?? DIRECTOR_PACK_BUDGET;
  const files: Array<{ name: string; sha256: string }> = [], text: string[] = [], dropped: string[] = [];
  let chars = 0;
  for (const name of packFileOrder(sel)) {
    const t = readPinned(dir, name, pins);
    if (name !== 'core.md' && name !== 'standards.md' && chars + t.length > budget) { dropped.push(name); continue; }
    files.push({ name, sha256: pins[name]! });
    text.push(t);
    chars += t.length;
  }
  const digest = sha256Hex(canonicalJson({ version: DIRECTOR_PACK_VERSION, budget, files: files.map((f) => [f.name, f.sha256]) }));
  return { version: DIRECTOR_PACK_VERSION, digest, files, text, chars, dropped };
}

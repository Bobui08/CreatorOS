import type { AgentRole } from './schemas.ts';

/**
 * F-13: per-role tool ALLOWLIST (not a regex denylist). Anything not listed is refused at validation time.
 * Generic shell, network fetch, publish, credential and approval tools are never listed for any role.
 * Names are provider-neutral; adapters map them to vendor flags (A4) and must not widen them.
 */
export const ROLE_TOOL_ALLOWLIST: Readonly<Record<AgentRole, readonly string[]>> = {
  research: ['read_input', 'write_output'],
  script: ['read_input', 'write_output'],
  scene: ['read_input', 'write_output'],
  review: ['read_input', 'write_output'],
  metadata: ['read_input', 'write_output'],
};

/** Environment variables a provider subprocess may inherit (N-02). Everything else is dropped. */
export const CHILD_ENV_ALLOWLIST: readonly string[] = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'TZ', 'COMSPEC', 'ComSpec'];

/** Keys that look like credentials or paid endpoints; stripped even if someone adds them to the allowlist (CR-05). */
export const METERED_OR_SECRET_ENV = /(API[_-]?KEY|TOKEN|SECRET|PASSWORD|COOKIE|CREDENTIAL|ANTHROPIC_|OPENAI_|GEMINI_|GOOGLE_API|COMPOSIO|AWS_|AZURE_|BASE_URL|ENDPOINT|PROXY)/i;

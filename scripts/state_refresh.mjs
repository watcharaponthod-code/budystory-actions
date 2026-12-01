// Keep-alive: write the freshly rotated Google session back into secret YT_STORAGE_STATE.
// Needs secret SECRETS_PAT (fine-grained PAT, only this repo, "Secrets: Read and write"); GITHUB_TOKEN cannot write secrets.
// Never logs cookie values: the packed state goes to `gh secret set` via stdin only; only a short status string is returned.
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';

export async function refreshStorageSecret(context, ua) {
  const pat = process.env.SECRETS_PAT, repo = process.env.GITHUB_REPOSITORY;
  if (!pat || !repo) return 'skipped: SECRETS_PAT/GITHUB_REPOSITORY not set';
  const state = await context.storageState();
  const keep = d => /(^|\.)(google|youtube)\.[a-z.]+$/.test(String(d).replace(/^\./, ''));
  state.cookies = state.cookies.filter(c => keep(c.domain));
  state.origins = (state.origins || []).filter(o => /(google|youtube)\./.test(o.origin));
  if (!state.cookies.some(c => /google\./.test(c.domain) && /^(SID|__Secure-1PSID|SAPISID)$/.test(c.name))) return 'skipped: no Google session cookies (not logged in)';
  const packed = gzipSync(JSON.stringify({ state, ua })).toString('base64');
  if (packed.length > 48000) return `skipped: packed state ${packed.length} chars > 48000 limit`;
  const r = spawnSync('gh', ['secret', 'set', 'YT_STORAGE_STATE', '--repo', repo], { input: packed, encoding: 'utf8', env: { ...process.env, GH_TOKEN: pat } });
  return r.status === 0 ? `updated YT_STORAGE_STATE (${packed.length} chars)` : 'failed: ' + String(r.stderr || '').split('\n')[0].slice(0, 160);
}

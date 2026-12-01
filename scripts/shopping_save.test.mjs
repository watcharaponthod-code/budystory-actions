import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { finishShoppingPicker, confirmShoppingSaved } from './shopping_save.mjs';

function fixture(failure) {
  const events = [];
  const make = name => ({
    and(other) { events.push(`${name}:and:${other.name}`); return this; }, name,
    locator(selector) { assert.match(selector, /ancestor::ytcp-dialog/); return make('picker'); },
    async waitFor({ state }) {
      events.push(`${name}:${state}`);
      if (failure === `${name}:${state}`) throw new Error('Timeout: element did not change state');
    },
    async click(options) {
      const action = options.trial ? 'trial' : 'click'; events.push(`${name}:${action}`);
      assert.equal(options.force, undefined);
      if (failure === `${name}:${action}` || failure === `${name}:pointer`) throw new Error('element intercepts pointer events\nhttps://example.invalid/private');
    },
    async focus() { events.push(`${name}:focus`); },
    async evaluate() { return true; }
  });
  const page = {
    locator(selector) {
      if (selector.includes('.footer')) { assert.match(selector, /:has\(#search-input\)/); assert.match(selector, /button:visible/); return make('done'); }
      assert.equal(selector, 'button:visible'); return make('visible');
    },
    getByRole(role, options) { assert.equal(role, 'button'); return make(options.name.test('Save') ? 'save' : 'done-role'); },
    keyboard: { async press(key) { events.push(`key:${key}`); } },
    async evaluate() { return [{ label: 'เสร็จ', covered: true }]; }
  };
  return { page, events };
}

test('requires picker hidden before attempting Save; success only returns transition', async () => {
  const { page, events } = fixture();
  assert.deepEqual(await finishShoppingPicker(page), { ok: true, method: 'pointer', saveMethod: 'pointer' });
  assert.ok(events.indexOf('picker:hidden') < events.indexOf('save:trial'));
  assert.ok(events.indexOf('done:trial') < events.indexOf('done:click'));
});
for (const [failure, stage] of [['done:visible','done-target'], ['picker:hidden','picker-close']]) {
  test(`${failure} refuses Save and retains diagnosis`, async () => {
    const { page, events } = fixture(failure);
    const result = await finishShoppingPicker(page);
    assert.equal(result.ok, false); assert.equal(result.stage, stage);
    assert.ok(!events.includes('save:click')); assert.ok(!events.includes('save:trial'));
    assert.equal(result.controls[0].covered, true);
    assert.ok(!result.reason.includes('https://'));
  });
}
test('covered Done falls back to keyboard Enter on the focused button, never force', async () => {
  const { page, events } = fixture('done:pointer');
  const result = await finishShoppingPicker(page);
  assert.deepEqual(result, { ok: true, method: 'keyboard', saveMethod: 'pointer' });
  assert.ok(events.indexOf('done:focus') < events.indexOf('key:Enter'));
  assert.ok(events.indexOf('key:Enter') < events.indexOf('picker:hidden'));
});
test('focus not landing on Done after pointer failure refuses Save', async () => {
  const f = fixture('done:pointer'); const orig = f.page.locator.bind(f.page);
  f.page.locator = sel => { const l = orig(sel); if (l.name === 'done') l.evaluate = async () => false; return l; };
  const result = await finishShoppingPicker(f.page);
  assert.equal(result.ok, false); assert.equal(result.stage, 'done-click');
  assert.match(result.reason, /did not take focus/); assert.ok(!f.events.includes('key:Enter'));
});
test('pointer and focus both failing refuses Save', async () => {
  const f = fixture('done:pointer'); f.page.keyboard.press = async () => { throw new Error('key failed'); };
  const result = await finishShoppingPicker(f.page);
  assert.equal(result.ok, false); assert.equal(result.stage, 'done-click');
  assert.ok(!f.events.includes('save:focus'));
});
test('Save blocked is failure, never persistence success', async () => {
  const f = fixture('save:pointer'); f.page.keyboard.press = async () => { throw new Error('key failed'); };
  const result = await finishShoppingPicker(f.page);
  assert.equal(result.ok, false); assert.equal(result.stage, 'save-click');
});
test('serialized cloud program compiles with helper', () => {
  const source = readFileSync(new URL('./tag_cloud.mjs', import.meta.url), 'utf8');
  const choose = source.slice(source.indexOf('function choose('), source.indexOf('// คำค้น'));
  const tag = source.slice(source.indexOf('const tagOne ='), source.indexOf('const recovery ='));
  const context = vm.createContext({ PER_CLIP: 1, finishShoppingPicker, confirmShoppingSaved });
  vm.runInContext(choose + tag + ';globalThis.generated=tagOne("0YSvh2FDoZs",[{q:"fan",must:["fan"],min:300,max:1500}],false,false)', context);
  new vm.Script('(' + context.generated + ')');
  assert.match(context.generated, /picker-close/);
});

function savePage(probe) { let n = 0; return { async evaluate() { return probe(n++); }, async waitForTimeout() {} }; }
test('save confirmed by toast or disabled Save, never by timeout', async () => {
  assert.deepEqual((await confirmShoppingSaved(savePage(() => ({ toast: 'บันทึกแล้ว', saveGone: false, toastSaved: true })))).signal, 'toast');
  assert.equal((await confirmShoppingSaved(savePage(n => ({ toast: '', saveGone: n > 3, toastSaved: false })))).signal, 'save-disabled');
  const bad = await confirmShoppingSaved(savePage(() => ({ toast: '', saveGone: false, toastSaved: false })));
  assert.equal(bad.ok, false); assert.match(bad.reason, /still pending/);
});
test('generated program waits for save confirmation and retries toolbar after reload', () => {
  const source = readFileSync(new URL('./tag_cloud.mjs', import.meta.url), 'utf8');
  assert.match(source, /save-unconfirmed/); assert.match(source, /no-toolbar-after-save/);
  assert.ok(source.indexOf('confirmShoppingSaved.toString()') < source.indexOf('page.reload'));
});
test('existing products: matching = already, other = needs-review, run not failed', () => {
  const source = readFileSync(new URL('./tag_cloud.mjs', import.meta.url), 'utf8');
  assert.match(source, /match \? 'already' : 'needs-review'/);
  assert.match(source, /\['tagged', 'already'\]\.includes\(r\.status\)\) await api/);
  assert.match(source, /'dry', 'no-toolbar', 'needs-review'\]/);
});
test('LIMIT counts successes so a no-results head clip never blocks the queue', () => {
  const source = readFileSync(new URL('./tag_cloud.mjs', import.meta.url), 'utf8');
  assert.match(source, /okCount >= LIMIT \|\| tried >= MAX_TRY/);
  assert.doesNotMatch(source, /\.slice\(0, \+process\.env\.LIMIT/);
});
test('choose tolerates +30% above max but keeps must/min', () => {
  const source = readFileSync(new URL('./tag_cloud.mjs', import.meta.url), 'utf8');
  const fn = source.slice(source.indexOf('function choose('), source.indexOf('// คำค้น'));
  const choose = vm.runInNewContext('(' + fn.replace(/^function choose/, 'function') + ')');
  const r = (title, price) => ({ title, text: '฿' + price + '.00 | 10%' });
  assert.equal(choose([r('ชั้นเก็บของในครัว A', 798)], ['ชั้นเก็บของ'], 454, 758)?.price, 798);   // 798 <= 758*1.3
  assert.equal(choose([r('ชั้นเก็บของในครัว A', 1000)], ['ชั้นเก็บของ'], 454, 758), undefined);   // เกิน +30%
  assert.equal(choose([r('เคสโทรศัพท์', 700)], ['ชั้นเก็บของ'], 454, 758), undefined);            // ผิดคำ must
  assert.equal(choose([r('ชั้นเก็บของ', 300)], ['ชั้นเก็บของ'], 454, 758), undefined);            // ต่ำกว่า min
});
test('keep-alive refresh never runs without PAT and never prints state', async () => {
  const { refreshStorageSecret } = await import('./state_refresh.mjs');
  const saved = process.env.SECRETS_PAT; delete process.env.SECRETS_PAT;
  assert.match(await refreshStorageSecret({ storageState: async () => { throw new Error('must not read state'); } }, 'ua'), /^skipped/);
  process.env.SECRETS_PAT = 'x'; process.env.GITHUB_REPOSITORY = 'o/r';
  const none = await refreshStorageSecret({ storageState: async () => ({ cookies: [{ domain: '.google.com', name: 'NID', value: 'SECRETVALUE' }], origins: [] }) }, 'ua');
  assert.match(none, /not logged in/); assert.ok(!none.includes('SECRETVALUE'));
  if (saved === undefined) delete process.env.SECRETS_PAT; else process.env.SECRETS_PAT = saved;
});

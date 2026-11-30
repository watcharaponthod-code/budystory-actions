import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { finishShoppingPicker } from './shopping_save.mjs';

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
      if (failure === `${name}:${action}`) throw new Error('element intercepts pointer events\nhttps://example.invalid/private');
    }
  });
  const page = {
    locator(selector) {
      if (selector.includes('.footer')) { assert.match(selector, /:has\(#search-input\)/); assert.match(selector, /button:visible/); return make('done'); }
      assert.equal(selector, 'button:visible'); return make('visible');
    },
    getByRole(role, options) { assert.equal(role, 'button'); return make(options.name.test('Save') ? 'save' : 'done-role'); },
    async evaluate() { return [{ label: 'เสร็จ', covered: true }]; }
  };
  return { page, events };
}

test('requires picker hidden before attempting Save; success only returns transition', async () => {
  const { page, events } = fixture();
  assert.deepEqual(await finishShoppingPicker(page), { ok: true });
  assert.ok(events.indexOf('picker:hidden') < events.indexOf('save:trial'));
  assert.ok(events.indexOf('done:trial') < events.indexOf('done:click'));
});
for (const [failure, stage] of [['done:visible','done-target'], ['done:trial','done-actionability'], ['done:click','done-click'], ['picker:hidden','picker-close']]) {
  test(`${failure} refuses Save and retains diagnosis`, async () => {
    const { page, events } = fixture(failure);
    const result = await finishShoppingPicker(page);
    assert.equal(result.ok, false); assert.equal(result.stage, stage);
    assert.ok(!events.includes('save:click')); assert.ok(!events.includes('save:trial'));
    assert.equal(result.controls[0].covered, true);
    assert.ok(!result.reason.includes('https://'));
  });
}
test('Save blocked is failure, never persistence success', async () => {
  const { page } = fixture('save:trial');
  const result = await finishShoppingPicker(page);
  assert.equal(result.ok, false); assert.equal(result.stage, 'save-actionability');
});
test('serialized cloud program compiles with helper', () => {
  const source = readFileSync(new URL('./tag_cloud.mjs', import.meta.url), 'utf8');
  const choose = source.slice(source.indexOf('function choose('), source.indexOf('// คำค้น'));
  const tag = source.slice(source.indexOf('const tagOne ='), source.indexOf('const recovery ='));
  const context = vm.createContext({ PER_CLIP: 1, finishShoppingPicker });
  vm.runInContext(choose + tag + ';globalThis.generated=tagOne("0YSvh2FDoZs",[{q:"fan",must:["fan"],min:300,max:1500}],false,false)', context);
  new vm.Script('(' + context.generated + ')');
  assert.match(context.generated, /picker-close/);
});

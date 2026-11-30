// Complete only the open shopping picker; never force or synthesize a click.
// Serialized into tagOne, so keep this function self-contained.
export async function finishShoppingPicker(page) {
  let stage = 'done-target';
  const done = page.locator('ytcp-dialog#main-dialog:has(#search-input) .footer button:visible')
    .and(page.getByRole('button', { name: /^(เสร็จ|เสร็จสิ้น|Done)$/ }));
  const describe = () => page.evaluate(() => [...document.querySelectorAll('ytcp-dialog#main-dialog .footer button, #save, #save button')].slice(0, 20).map(e => {
    const r = e.getBoundingClientRect(), style = getComputedStyle(e);
    const hit = r.width && r.height ? document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) : null;
    const label = n => n ? { tag: n.tagName, id: n.id, role: n.getAttribute('role'), label: n.getAttribute('aria-label')?.slice(0, 80) } : null;
    return { ...label(e), text: e.innerText?.trim().slice(0, 80), disabled: !!e.disabled, ariaDisabled: e.getAttribute('aria-disabled'),
      rect: { x:r.x, y:r.y, width:r.width, height:r.height }, display:style.display, visibility:style.visibility,
      covered: !!hit && hit !== e && !e.contains(hit), hit: label(hit) };
  }));
  try {
    // Strict mode refuses ambiguity. :visible excludes retained/hidden dialog copies.
    await done.waitFor({ state: 'visible', timeout: 15000 });
    const picker = done.locator('xpath=ancestor::ytcp-dialog[@id="main-dialog"][1]');
    stage = 'done-actionability';
    await done.click({ trial: true, timeout: 15000 });
    stage = 'done-click';
    await done.click({ timeout: 15000 });
    stage = 'picker-close';
    await picker.waitFor({ state: 'hidden', timeout: 15000 });
    // No Save until the picker demonstrably closed.
    stage = 'save-target';
    const save = page.getByRole('button', { name: /^(บันทึก|Save)$/ }).and(page.locator('button:visible'));
    await save.waitFor({ state: 'visible', timeout: 15000 });
    stage = 'save-actionability';
    await save.click({ trial: true, timeout: 15000 });
    stage = 'save-click';
    await save.click({ timeout: 15000 });
    return { ok: true }; // This is only a transition; caller must verify products after reload.
  } catch (e) {
    // Keep only actionability details, never a full page, cookie, trace, or screenshot.
    const lines = String(e.message).split('\n').filter(line => !/https?:\/\//i.test(line));
    return { ok: false, stage, reason: lines.join('\n').slice(0, 2400), controls: await describe().catch(() => []) };
  }
}

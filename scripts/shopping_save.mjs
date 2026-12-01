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
  const overlays = () => page.evaluate(() => {
    const shape = e => {
      const s = getComputedStyle(e), r = e.getBoundingClientRect();
      return { tag: e.tagName, id: e.id, role: e.getAttribute('role'),
        opened: e.hasAttribute('opened'), ariaModal: e.getAttribute('aria-modal'),
        zIndex: s.zIndex, position: s.position, pointerEvents: s.pointerEvents,
        display: s.display, visibility: s.visibility,
        rect: { x:r.x, y:r.y, width:r.width, height:r.height } };
    };
    // Geometry and structure, plus title/button labels of the stacked (non-picker) dialog only: never input values or URLs.
    const blocker = e => {
      const host = e.parentElement;
      if (e.tagName !== 'TP-YT-PAPER-DIALOG' || !host || host.id === 'main-dialog') return {};
      return { dialogText: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 400),
        dialogButtons: [...e.querySelectorAll('button')].map(b => (b.getAttribute('aria-label') || b.innerText || '').trim().slice(0, 40)).filter(Boolean) };
    };
    return { active: document.activeElement ? shape(document.activeElement) : null,
      layers: [...document.querySelectorAll('tp-yt-iron-overlay-backdrop, ytcp-dialog, [role="dialog"], [aria-modal="true"]')]
        .filter(e => { const r=e.getBoundingClientRect(); return r.width && r.height; })
        .slice(0, 20).map(e => ({ ...shape(e), ...blocker(e), parent: e.parentElement ? shape(e.parentElement) : null })) };
  });
  // Pointer first (short, honest actionability). If a backdrop still covers the target, fall back to
  // real keyboard activation on the exact focused button: no force, no JS click, no element removal.
  const activate = async target => {
    try { await target.click({ trial: true, timeout: 4000 }); await target.click({ timeout: 8000 }); return 'pointer'; }
    catch (pointerError) {
      await target.focus({ timeout: 5000 });
      if (!(await target.evaluate(el => el === document.activeElement))) {
        throw new Error('keyboard fallback: target did not take focus (focus trap/overlay). pointer error: ' + String(pointerError.message).split(String.fromCharCode(10))[0]);
      }
      await page.keyboard.press('Enter');
      return 'keyboard';
    }
  };
  let method = 'pointer';
  try {
    // Strict mode refuses ambiguity. :visible excludes retained/hidden dialog copies.
    await done.waitFor({ state: 'visible', timeout: 15000 });
    const picker = done.locator('xpath=ancestor::ytcp-dialog[@id="main-dialog"][1]');
    stage = 'done-click';
    method = await activate(done);
    stage = 'picker-close';
    await picker.waitFor({ state: 'hidden', timeout: 15000 });
    // No Save until the picker demonstrably closed.
    stage = 'save-target';
    const save = page.getByRole('button', { name: /^(บันทึก|Save)$/ }).and(page.locator('button:visible'));
    await save.waitFor({ state: 'visible', timeout: 15000 });
    stage = 'save-click';
    const saveMethod = await activate(save);
    return { ok: true, method, saveMethod }; // Only a transition; caller must verify products after reload.
  } catch (e) {
    // Keep only actionability details, never a full page, cookie, trace, or screenshot.
    const lines = String(e.message).split('\n').filter(line => !/https?:\/\//i.test(line));
    return { ok: false, stage, reason: lines.join('\n').slice(0, 2400), controls: await describe().catch(() => []), overlays: await overlays().catch(() => null) };
  }
}

// After Save is clicked, wait for real evidence the save went through before any reload:
// a saved toast, or the Save button turning disabled again (it is enabled only while changes are pending).
// Serialized into tagOne, so keep this self-contained. Never returns ok on a timeout.
export async function confirmShoppingSaved(page) {
  const probe = () => page.evaluate(() => {
    const toast = [...document.querySelectorAll('ytcp-toast, tp-yt-paper-toast, #toast-item, [role="alert"]')]
      .map(e => (e.innerText || '').trim()).filter(Boolean).join(' | ').slice(0, 200);
    const btn = document.querySelector('ytcp-button#save');
    const saveGone = !btn || btn.hasAttribute('hidden') || btn.getAttribute('aria-disabled') === 'true' || !!btn.disabled;
    return { toast, saveGone, toastSaved: /บันทึก(แล้ว|เรียบร้อย)|การเปลี่ยนแปลง.*บันทึก|saved/i.test(toast) };
  });
  let last = null;
  for (let i = 0; i < 40; i++) {
    last = await probe().catch(() => null);
    if (last && (last.toastSaved || last.saveGone)) return { ok: true, signal: last.toastSaved ? 'toast' : 'save-disabled', toast: last.toast };
    await page.waitForTimeout(500);
  }
  return { ok: false, reason: 'no saved toast and Save button still pending after 20s', last };
}

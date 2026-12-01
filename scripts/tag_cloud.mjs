// ปักตะกร้าสินค้าใน YouTube Studio บนเครื่องของ GitHub (ผู้ใช้สั่ง 2026-11-24: ไม่รันบนเครื่องตัวเอง)
// Cloudflare Worker บอกว่าคลิปรีวิวไหนยังไม่ปัก + คำค้น (/tagtodo) และจดผล (/tagdone) · เบราว์เซอร์ล็อกอินด้วย cookie Google ใน secret YT_STORAGE_STATE
// choose + tagOne คัดลอกจาก scripts/tag_products.mjs ของโปรเจกต์ (ตัวที่เคยรันบนเครื่อง) แก้ที่นั่น = แก้ที่นี่ด้วย
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { finishShoppingPicker, confirmShoppingSaved } from './shopping_save.mjs';
import { refreshStorageSecret } from './state_refresh.mjs';

const W = process.env.WORKER_URL, K = process.env.CF_RUN_KEY, dry = process.env.DRY === 'true', PER_CLIP = 1;
const CHANNEL = 'UCJ5qIG4kQvvMlN8BR98gjeA';
const api = async path => { const r = await fetch(`${W}${path}&key=${K}`); if (!r.ok) throw new Error(`${path.split('?')[0]} ${r.status}`); return r.text(); };

function choose(results, must, min, max = Infinity) {
  return results.map((r, i) => ({ ...r, i, pct: +(r.text.match(/([0-9.]+) *%/)?.[1] ?? 0), price: +(r.text.match(/฿ *([0-9,.]+)/)?.[1].replace(/,/g, '') ?? 0) }))
    .filter(r => must.every(m => r.title.toLowerCase().includes(m)) && r.price >= min && r.price <= (max === Infinity ? Infinity : max * 1.3)).sort((a, b) => b.price * b.pct - a.price * a.pct)[0];
}

// คำค้นของฮิตรายสัปดาห์เป็นชื่อร้านยาวโดนตัด ('กระเป๋าโท้ตเก็บอาหาร 6 12Lกระเป๋าใส่อาหา') Studio ค้นไม่เจอ → ข้อสองค้นด้วยชื่อสั้น cat คงเงื่อนไขหมวดและช่วงราคาเดิม
// รันใน Chrome: คืน {status, products}. คลิกด้วย JS เพราะ Studio รายงาน element เป็น hidden กับ Playwright
const tagOne = (id, queries, dry, retag) => `async (page) => {
  const sleep = ms => page.waitForTimeout(ms);
  await page.goto('https://studio.youtube.com/video/${id}/edit', { timeout: 45000, waitUntil: 'commit' }).catch(() => {});
  try { await page.waitForSelector('#shopping-toolbar-edit', { state: 'attached', timeout: 30000 }); } catch { return { status: 'no-toolbar' }; }   // ยังไม่เผยแพร่/ติดแท็กไม่ได้
  await sleep(3000);
  const selected = () => page.evaluate(() => [...document.querySelectorAll('ytcp-dialog#main-dialog .ytshoppingProductPickerSelectedProduct .ytcpYtshoppingProductProductTitle, ytcp-dialog#main-dialog [class*=SelectedProduct] [class*=ProductTitle]')].map(e => e.textContent.trim()).filter(Boolean));
  // Never infer success from the absence of an empty-state message.

  await page.evaluate(() => document.querySelector('#shopping-toolbar-edit').click());
  await page.waitForSelector('ytcp-dialog#main-dialog #search-input', { state: 'attached', timeout: 20000 });
  await sleep(1500);
  if (${retag} && !${dry}) { await page.evaluate(() => document.querySelector('ytcp-dialog#main-dialog .ytshoppingProductPickerSelectedProductClearAll button')?.click()); await sleep(1500); }   // --retag: ล้างของเดิมก่อน
  const existing = await selected();
  if (existing.length) {   // ไม่ลบ/ไม่เขียนทับของเดิม: ชื่อเดิมมีคำ must ครบ = ปักถูกอยู่แล้ว (already) · ไม่ตรง = needs-review ให้คนดู
    const must = ${JSON.stringify(queries[0]?.must || [])};
    const match = must.length && existing.some(t => must.every(m => t.toLowerCase().includes(m)));
    return { status: match ? 'already' : 'needs-review', existing };
  }
  const products = []; const expected = []; let seen = [];
  for (const P of ${JSON.stringify(queries)}) {
    const q = P.q;
    if (products.length >= ${PER_CLIP}) break;
    await page.evaluate(q => { const i = document.querySelector('ytcp-dialog#main-dialog #search-input'); i.focus(); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); }, q);
    await page.keyboard.press('Enter').catch(() => {});
    const choose = ${choose.toString()}; let p;
    for (let t = 0; t < 20; t++) {   // ≤30 วิ (cloud ช้า 15 วิไม่พอ 11-25) รอจนผลค้นเปลี่ยนจากคำค้นก่อนหน้าและนิ่ง
      await sleep(1500);
      const r = await page.evaluate(() => document.querySelector('ytcp-dialog#main-dialog tp-yt-paper-progress')?.hasAttribute('active') ? [] : [...document.querySelectorAll('ytcp-dialog#main-dialog ytshopping-product-picker-search-result')].map(e => ({ title: e.querySelector('.ytcpYtshoppingProductProductTitle')?.innerText.trim() || '', text: e.innerText })));
      if (r.length) seen = r.slice(0, 4).map(x => x.text.replace(/\s+/g, ' ').slice(0, 110));
      if ((p = choose(r, P.must, P.min, P.max ?? Infinity))) break;   // รอจนผลค้นมีรุ่นที่ค้นจริง (ผลค้างจากคำค้นก่อน/รายการแนะนำเริ่มต้นไม่ผ่าน)
    }
    if (!p || products.some(x => x.startsWith(p.title.slice(0, 50)))) continue;
    expected.push(p.title);
    products.push(p.title.slice(0, 50) + ' ฿' + p.price + ' ' + p.pct + '%');
    if (!${dry}) { await page.evaluate(i => document.querySelectorAll('ytcp-dialog#main-dialog ytshopping-product-picker-search-result')[i].querySelector('.tag-product-button').click(), p.i); await sleep(1200); }
  }
  if (!products.length) return { status: 'no-results', seen };   // seen = ผลค้นที่ cloud เห็นจริง ไว้ไล่ว่าทำไมไม่ผ่าน
  if (${dry}) return { status: 'dry', products };
  const before = await selected();
  if (!expected.every(title => before.includes(title))) return { status: 'selection-unverified', products, expected, before };
  const diagnostics = () => page.evaluate(() => [...document.querySelectorAll('ytcp-dialog#main-dialog button, #save, #save button, ytcp-button#save')].map(e => ({tag:e.tagName,id:e.id,text:e.innerText?.trim().slice(0,80),disabled:e.disabled,aria:e.getAttribute('aria-disabled')})));
  const finish = ${finishShoppingPicker.toString()};
  const transition = await finish(page);
  if (!transition.ok) return { status: 'save-unavailable', products, expected, before, ...transition };
  const confirmed = await (${confirmShoppingSaved.toString()})(page);
  if (!confirmed.ok) return { status: 'save-unconfirmed', products, expected, before, transition, confirmed };   // ไม่ reload ทิ้งการเปลี่ยนแปลงที่ยังไม่ติด
  await sleep(3000);
  // reload ให้ถูกจังหวะ: ไม่เจอ toolbar = โหลดหน้าใหม่ (สูงสุด 3 รอบ) ห้ามตรวจต่อเมื่อไม่มี toolbar
  let hasToolbar = false;
  for (let n = 0; n < 3 && !hasToolbar; n++) {
    await (n === 0 ? page.reload({ timeout: 45000, waitUntil: 'domcontentloaded' }) : page.goto('https://studio.youtube.com/video/${id}/edit', { timeout: 45000, waitUntil: 'domcontentloaded' })).catch(() => {});
    hasToolbar = await page.waitForSelector('#shopping-toolbar-edit', { state: 'attached', timeout: 30000 }).then(() => true, () => false);
  }
  if (!hasToolbar) return { status: 'no-toolbar-after-save', products, expected, before, transition, confirmed };
  await sleep(3000);
  await page.evaluate(() => document.querySelector('#shopping-toolbar-edit').click());
  await page.waitForSelector('ytcp-dialog#main-dialog #search-input', { state: 'attached', timeout: 20000 });
  let persisted = [];
  for (let t = 0; t < 10 && !persisted.length; t++) { await sleep(1500); persisted = await selected(); }   // รายการที่ผูกโหลดช้า รอก่อนตัดสินว่า not-saved
  return { status: expected.every(title => persisted.includes(title)) ? 'tagged' : 'not-saved', products, expected, before, persisted, transition, confirmed, controls: persisted.length ? undefined : await diagnostics() };

}`;

const recovery = process.env.RECOVERY === 'desk-fan' ? [{ id: '0YSvh2FDoZs', cat: 'พัดลมตั้งโต๊ะ', q: 'พัดลมตั้งโต๊ะ', must: ['พัดลมตั้งโต๊ะ'], min: 300, max: 1500 }] : null;
// LIMIT = จำนวนคลิปที่ปักสำเร็จ (tagged/already) ไม่ใช่จำนวนที่ลอง: คลิปหัวคิวที่หาสินค้าไม่เจอ (no-results) ไม่บล็อกคลิปถัดไป · ลองไม่เกิน MAX_TRY คลิป/รอบ (timeout 20 นาที)
const LIMIT = +process.env.LIMIT || 5, MAX_TRY = recoveryOr(4);
function recoveryOr(n) { return process.env.RECOVERY ? 1 : n; }
const KEEPALIVE = process.env.KEEPALIVE === '1';   // ไม่ปักอะไร: เปิด Studio แล้วเขียนเซสชันที่หมุนใหม่กลับเข้า secret (workflow yt-keepalive)
const todo = KEEPALIVE ? [] : recovery || JSON.parse(await api(`/tagtodo?days=${+process.env.DAYS || 3}`));
console.log('ต้องปัก', todo.length, 'คลิป');
if (!todo.length && !KEEPALIVE) process.exit(0);   // ไม่มีคลิปรีวิวค้าง = ไม่เปิดเบราว์เซอร์ ไม่แตะบัญชี Google

const saved = process.env.YT_STORAGE_STATE ? JSON.parse(gunzipSync(Buffer.from(process.env.YT_STORAGE_STATE, 'base64')).toString()) : {};   // gzip: cookie ดิบเกินเพดาน secret 48 KB
if (!saved.state) throw new Error('ไม่มี secret YT_STORAGE_STATE');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let fail = 0, okCount = 0, tried = 0; const review = [];
try {
  const context = await browser.newContext({ storageState: saved.state, userAgent: saved.ua, locale: 'th-TH', timezoneId: 'Asia/Bangkok', viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const run = code => (0, eval)(`(${code})`)(page);
  // Chrome มีหลายบัญชี: ไล่หา authuser ที่เข้า Studio ของ BudyStory ได้ ไม่เจอ = cookie หมดอายุ/Google ไม่รับเครื่องนี้ → ล้มดังๆ
  let acct = -1;
  for (let n = 0; n < 6 && acct < 0; n++) {
    await page.goto(`https://studio.youtube.com/channel/${CHANNEL}?authuser=${n}`, { timeout: 45000, waitUntil: 'commit' }).catch(() => {});
    await page.waitForTimeout(7000);
    if (await page.evaluate(() => !!document.querySelector('ytcp-navigation-drawer')).catch(() => false)) acct = n;
  }
  if (acct < 0) throw new Error('เข้า Studio ของ BudyStory ไม่ได้ (หน้า ' + new URL(page.url()).hostname + ') — cookie หมดอายุหรือ Google ขอยืนยันตัวตน ต้องส่ง cookie ใหม่');
  for (const c of todo) {
    if (okCount >= LIMIT || tried >= MAX_TRY) break;
    tried++;
    let r; try { r = await run(tagOne(c.id, [{ q: c.q, must: c.must, min: c.min, max: c.max ?? undefined }, { q: c.cat, must: c.must, min: c.min, max: c.max ?? undefined }], dry, false)); } catch (e) { r = { status: 'error', msg: String(e.message).slice(0, 2400) }; }
    console.log(c.id, c.cat, 'STATUS=' + r.status, 'STAGE=' + (r.stage || '-'));
    console.log(JSON.stringify(r));   // เต็ม ไม่ตัด: stage/reason/controls/overlays
    if (!dry && ['tagged', 'already'].includes(r.status)) await api(`/tagdone?id=${c.id}&status=${r.status}`);
    if (['tagged', 'already'].includes(r.status)) okCount++;
    if (r.status === 'needs-review') review.push({ id: c.id, cat: c.cat, existing: r.existing });   // ข้ามไปคลิปถัดไป ไม่ทำให้ run ล้ม
    if (!['tagged', 'already', 'dry', 'no-toolbar', 'needs-review'].includes(r.status)) fail++;
  }
  // keep-alive: เฉพาะเมื่อเข้า Studio ได้ (acct>=0) จึงเขียนเซสชันกลับ ไม่เอาเซสชันที่หลุดไปทับของดี
  console.log('keepalive:', await refreshStorageSecret(context, saved.ua).catch(e => 'failed: ' + String(e.message).slice(0, 120)));
} finally { await browser.close(); if (review.length) console.log('NEEDS-REVIEW (สินค้าเดิมไม่ตรง ไม่ได้แตะ):', JSON.stringify(review)); }
process.exitCode = fail ? 1 : 0;

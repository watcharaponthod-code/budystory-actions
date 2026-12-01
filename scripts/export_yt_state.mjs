// ส่งออกเซสชัน YouTube Studio ที่ผู้ใช้ล็อกอินเอง → ตั้ง secret YT_STORAGE_STATE ด้วยคำสั่งเดียว
// ใช้ (PowerShell ในโฟลเดอร์ github-actions):
//   npm i --no-save --no-audit --no-fund playwright@1.49.1 ; node scripts/export_yt_state.mjs
// ผู้ใช้ล็อกอินเอง (รหัสผ่าน/2-step/"ยืนยันว่าเป็นคุณ") — สคริปต์ไม่รู้และไม่เก็บรหัสผ่าน ไม่พิมพ์ค่าคุกกี้ ไม่อัปที่อื่นนอกจาก secret ของ repo
// เปิด Chrome ตัวจริงด้วยโปรไฟล์ชั่วคราวใหม่ (ไม่ใช่โปรไฟล์ประจำ) แล้วต่อด้วย CDP เพื่อไม่ให้ Google เห็นธง automation ตอนล็อกอิน
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';

const REPO = process.env.REPO || 'watcharaponthod-code/budystory-actions';
const CHANNEL = 'UCJ5qIG4kQvvMlN8BR98gjeA';
const VIDEO = process.env.VIDEO_ID || 'eWtZsEQqqxU';   // คลิปที่คิวปักค้างอยู่ ใช้ลองกดหน้า Shopping ให้ผ่านการยืนยัน
const PORT = 9333;
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find(existsSync);
if (!chrome) throw new Error('ไม่พบ Chrome');

const dir = mkdtempSync(join(tmpdir(), 'budystory-login-'));
const secretFile = join(dir, 'yt_storage_state.b64');
const proc = spawn(chrome, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${join(dir, 'profile')}`, '--no-first-run', '--no-default-browser-check',
  `https://studio.youtube.com/channel/${CHANNEL}`], { stdio: 'ignore', detached: false });
const ask = async q => { const rl = createInterface({ input: process.stdin, output: process.stdout }); const a = await rl.question(q); rl.close(); return a; };
let ok = false;
try {
  let browser;
  for (let i = 0; i < 30 && !browser; i++) { browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null); if (!browser) await new Promise(r => setTimeout(r, 1000)); }
  if (!browser) throw new Error('ต่อ Chrome ไม่ได้');
  const ctx = browser.contexts()[0];
  const page = ctx.pages()[0] || await ctx.newPage();
  console.log('\n1) ในหน้าต่าง Chrome ที่เด้งขึ้นมา: ล็อกอินบัญชีเจ้าของช่อง BudyStory จนเห็นหน้า YouTube Studio ของช่อง');
  await ask('   เสร็จแล้วกด Enter ที่นี่... ');
  await page.goto(`https://studio.youtube.com/video/${VIDEO}/edit`, { waitUntil: 'commit' }).catch(() => {});
  console.log('\n2) ตอนนี้หน้าแก้ไขคลิปเปิดอยู่: คลิก "แก้ไข" ในส่วนสินค้า (Shopping) → เลือกสินค้าอะไรก็ได้ → กด "เสร็จ" → "บันทึก"');
  console.log('   ถ้า Google ขึ้น "ยืนยันว่าเป็นคุณ" ให้กดถัดไปแล้วยืนยันให้จบ (รหัสผ่าน/2-step) จนบันทึกสำเร็จ — Google จะจำเซสชันนี้ว่ายืนยันแล้ว');
  console.log('   (สินค้าที่เลือกจะถูกปักจริงกับคลิปนี้ ถ้าไม่ต้องการ ให้เปลี่ยนเลข VIDEO_ID เป็นคลิปอื่นก่อนรัน: $env:VIDEO_ID="xxxxxxxxxxx")');
  await ask('   บันทึกสำเร็จแล้วกด Enter ที่นี่ (อย่าปิด Chrome)... ');
  const state = await ctx.storageState();
  const keep = d => /(^|\.)(google|youtube)\.[a-z.]+$/.test(String(d).replace(/^\./, ''));
  state.cookies = state.cookies.filter(c => keep(c.domain));
  state.origins = (state.origins || []).filter(o => /(google|youtube)\./.test(o.origin));
  const ua = await page.evaluate(() => navigator.userAgent);
  const packed = gzipSync(JSON.stringify({ state, ua })).toString('base64');
  if (packed.length > 48000) throw new Error('secret ใหญ่เกิน 48 KB (' + packed.length + ') — ล็อกเอาต์บัญชีอื่นใน Chrome ตัวนี้แล้วลองใหม่');
  writeFileSync(secretFile, packed, { mode: 0o600 });
  const r = spawnSync('gh', ['secret', 'set', 'YT_STORAGE_STATE', '-R', REPO], { input: packed, encoding: 'utf8' });
  if (r.status !== 0) {
    console.error('\nตั้ง secret ด้วย gh ไม่ได้ (ต้องล็อกอิน gh เป็นเจ้าของ repo: gh auth login): ' + (r.stderr || '').trim().split('\n')[0]);
    console.error('ไฟล์ยังอยู่ที่ ' + secretFile + ' — ตั้งเองที่ GitHub > repo > Settings > Secrets > YT_STORAGE_STATE (วางเนื้อไฟล์) แล้ว "ลบไฟล์นั้นทิ้งทันที"');
    process.exitCode = 1;
  } else { ok = true; console.log('\n✔ ตั้ง secret YT_STORAGE_STATE ใน ' + REPO + ' แล้ว (ขนาด ' + packed.length + ' ตัวอักษร ไม่แสดงค่า)'); }
  await browser.close().catch(() => {});
} finally {
  proc.kill();
  await new Promise(r => setTimeout(r, 1500));
  if (ok || process.exitCode !== 1) { try { rmSync(dir, { recursive: true, force: true }); console.log('ลบไฟล์ชั่วคราว/โปรไฟล์แล้ว'); } catch { console.log('ลบโฟลเดอร์ชั่วคราวไม่ได้ ลบเอง: ' + dir); } }
  else { try { rmSync(join(dir, 'profile'), { recursive: true, force: true }); } catch {} }
}

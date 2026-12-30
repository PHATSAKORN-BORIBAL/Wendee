// Uses the finished page like a person would. Needs Playwright with Chromium, openpyxl and LibreOffice.
// Usage: node tests/e2e.mjs [pictures]   (pictures: only take those for the README)
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("..", import.meta.url)), dir = mkdtempSync(tmpdir() + "/wendee-") + "/";
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: "C.UTF-8" } });      // for file names in Thai
async function open(options = {}, before) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "th-TH", timezoneId: "Asia/Bangkok", acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"], ...options }), p = await context.newPage();
  p.problems = []; p.asked = [];
  p.on("pageerror", (e) => p.problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") p.problems.push(m.text()); });
  p.on("request", (r) => { if (!/^(file|blob|data):/.test(r.url())) p.asked.push(r.url()); });
  if (before) await p.addInitScript(before);
  await p.goto("file://" + root + "dist/index.html");
  return p;
}
const check = async (name, fn) => { const t = Date.now(); await fn(); console.log(`  ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); };
const tab = async (p, name) => { await p.click(`nav a[href="#${name}"]`); await p.waitForSelector(`#${name}-view:not([hidden])`); };
const rest = async (p) => { await p.waitForTimeout(150); await p.waitForFunction(() => !document.body.classList.contains("busy"), null, { timeout: 60000 }); };
const news = (p) => p.textContent("#news");
/** The page's own count, and the state behind it. */
const state = (p) => p.evaluate(() => ({ wrong: complaints(problem(), month().roster || {}).length, roster: month().roster, at: S.at, cells: month().cells, team: S.team, before: lastDays() }));
const box = (p, text) => p.click(`#box button:has-text("${text}") >> nth=0`);

if (process.argv[2] === "pictures") {
  let p = await open({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1.25 });
  await rest(p); await p.screenshot({ path: root + "docs/img/roster.png" });
  await p.click("#tryHard"); await p.waitForSelector("#news.never"); await p.waitForFunction(() => !news.wait, null, { timeout: 60000 }); await p.evaluate(() => scrollTo(0, 250)); await p.waitForTimeout(300); await p.screenshot({ path: root + "docs/img/impossible.png" });
  p = await open({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1.25 });
  await rest(p); const d = await p.evaluate(() => { const r = month().roster.p3; let q = 13; while (!(r[q].length && r[q + 1].length)) q++; return q; });
  await p.click(`#c2_${d}`); await box(p, "2 วัน"); await rest(p); await p.evaluate(() => scrollTo(0, 250)); await p.waitForTimeout(300); await p.screenshot({ path: root + "docs/img/repair.png" });
  await browser.close(); process.exit(0);
}

const p = await open();
await check("the first visit shows a finished, faultless roster", async () => { await rest(p); assert.match(await news(p), /ครบทุกช่อง/); assert.equal((await state(p)).wrong, 0); assert.ok(await p.isVisible("#welcome")); });
await check("sudden leave: earlier days stay, the person is free, nothing is broken", async () => {
  const a = await state(p), d = a.roster.p3.findIndex((q, i) => i > 12 && q.length && a.roster.p3[i + 1].length);
  await p.click(`#c2_${d}`); await box(p, "2 วัน"); await rest(p);
  const b = await state(p); assert.equal(b.wrong, 0); assert.match(await news(p), /แก้แล้ว/); assert.match(await news(p), /พิสูจน์แล้ว/);
  for (const id in a.roster) assert.deepEqual(b.roster[id].slice(0, d), a.roster[id].slice(0, d));
  assert.deepEqual(b.roster.p3.slice(d, d + 2), [[], []]);
  await p.click('#news button:has-text("คัดลอก")'); assert.match(await p.evaluate(() => navigator.clipboard.readText()), /→/);
  await p.click("#undo"); assert.deepEqual((await state(p)).roster, a.roster);
});
await check("pinning somebody against the rules is noticed and mended around the pin", async () => {
  const a = await state(p), i = a.team.people.findIndex((q) => { const r = a.roster[q.id]; return r[14][0] === "e" && !r[15].length; }), at = i < 0 ? [0, 15] : [i, 15];
  await p.click(`#c${at[0]}_${at[1]}`); await box(p, "ดึก"); assert.ok((await state(p)).wrong > 0); assert.match(await news(p), /จุดที่ไม่ผ่าน/);
  await p.click("#news button.main"); await rest(p);
  const b = await state(p); assert.equal(b.wrong, 0); assert.deepEqual(b.roster[a.team.people[at[0]].id][15], ["n"]);
});
await check("Excel, picture, calendar and text are what the screen shows", async () => {
  const get = async (go, file) => { if (!(await p.evaluate(() => document.querySelector("#box").open))) await p.click("#export"); const [d] = await Promise.all([p.waitForEvent("download"), go()]); await d.saveAs(dir + file); await p.waitForTimeout(250); return d.suggestedFilename(); };
  assert.match(await get(() => box(p, "Excel"), "r.xlsx"), /^ตารางเวร .+\.xlsx$/); await get(() => box(p, "รูปภาพ"), "r.png"); assert.match(await get(() => box(p, "ปฏิทิน"), "r.ics"), /แก้ว\.ics$/);
  const s = await state(p); writeFileSync(dir + "truth.json", JSON.stringify({ people: s.team.people, days: s.roster.p1.length, short: Object.fromEntries(s.team.shifts.map((q) => [q.id, q.short])), roster: s.roster }));
  assert.match(execFileSync("python3", ["tests/files.py", dir], { cwd: root, encoding: "utf8" }), /files ok/);
  await p.click("#export"); await box(p, "คัดลอก"); assert.match(await p.evaluate(() => navigator.clipboard.readText()), /แก้ว: \d/);
});
await check("the next month knows how the last one ended", async () => {
  const a = await state(p); await p.click("#next"); assert.match(await news(p), /ยังไม่ได้จัด/); await p.click("#make"); await rest(p);
  const b = await state(p); assert.equal(b.wrong, 0); for (const q of a.team.people) assert.deepEqual(b.before[q.id], a.roster[q.id].slice(-7).map((x) => x[0] ?? null));
  await p.click("#lastWeek"); assert.equal(await p.locator("#grid thead .past").count(), 7); await p.click("#lastWeek"); await p.click("#prev"); assert.deepEqual((await state(p)).roster, a.roster);
});
await check("an impossible month: reason, checked proof, ways out", async () => {
  await p.click("#tryHard"); await p.waitForSelector("#news.never", { timeout: 30000 }); const t = await news(p);
  assert.match(t, /วันที่ 13/); assert.match(t, /เหลือ 2 คน/); assert.match(t, /ตรวจบทพิสูจน์แล้ว/);
  await p.waitForFunction(() => !news.wait, null, { timeout: 90000 }); const ways = await p.locator("#news .ways li").allTextContents(); assert.ok(ways.some((w) => /เพิ่มคนอีก 1 คน/.test(w))); assert.ok(ways.some((w) => /ปล่อยว่าง/.test(w))); assert.ok(ways.some((w) => /ขอคืนวันลา/.test(w)));
});
for (const [name, text] of [["one more person", "เพิ่มคนอีก"], ["places left empty", "ปล่อยว่าง"], ["leave given back", "ขอคืนวันลา"]]) await check(`way out taken: ${name}`, async () => {
  await p.click(`#news .ways li:has-text("${text}") button`); await rest(p); assert.equal((await state(p)).wrong, 0); const t = await news(p); if (text === "ปล่อยว่าง") { assert.match(t, /ต้องหาคนนอก/); assert.ok(await p.locator("#grid .n.out").count()); } else assert.match(t, /ครบทุกช่อง/);
  await p.click("#undo"); await p.click("#make"); await p.waitForSelector("#news.never", { timeout: 30000 }); await p.waitForFunction(() => !news.wait, null, { timeout: 90000 });
});
await check("my own team, pasted from a list with numbers, tabs and HTML in it", async () => {
  await p.click("#startOwn"); await box(p, "ร้าน"); await p.fill("#box textarea", "1. สมชาย\tพนักงาน\n2) <img src=x onerror=alert(1)>\n\nมาลี\nวิชัย\nก้อง\nดาว\n"); await box(p, "เริ่ม"); await p.click("#make"); await rest(p);
  const s = await state(p); assert.deepEqual(s.team.people.map((q) => q.name), ["สมชาย", "<img src=x onerror=alert(1)>", "มาลี", "วิชัย", "ก้อง", "ดาว"]); assert.equal(s.wrong, 0); assert.equal(await p.locator("#grid img").count(), 0); assert.ok(!(await p.isVisible("#welcome")));
});
await check("team and rules can be changed", async () => {
  await tab(p, "team"); await p.click("#people tbody tr:nth-child(1) .chips:not(.not) button"); await p.click("#people tbody tr:nth-child(2) .not button >> nth=0"); await p.click("#addTag, #tags button:has-text('เพิ่ม')");
  await tab(p, "rules"); await p.fill("#limits label:nth-child(4) input", "4"); await p.keyboard.press("Tab"); await p.locator("#addNeed select").first().selectOption({ index: 0 }); await p.click("#addNeed button");
  await tab(p, "roster"); await p.click("#make"); await rest(p); const s = await state(p); assert.equal(s.team.rules.run, 4); assert.equal(s.team.need.length, 3); assert.ok(s.team.people[1].not.length === 1);
  if (s.roster) { assert.equal(s.wrong, 0); assert.ok(s.roster.p2.flat().every((q) => q !== s.team.people[1].not[0])); } else assert.ok(await p.isVisible("#news.never"));
  await tab(p, "team"); await p.click("#enough"); await p.waitForFunction(() => /อย่างน้อย \d+ คน/.test(document.querySelector("#enoughOut").textContent), null, { timeout: 30000 });
});
await check("everything survives a reload, a backup and a restore", async () => {
  await tab(p, "more"); const a = await state(p), [d] = await Promise.all([p.waitForEvent("download"), p.click("#saveFile")]); await d.saveAs(dir + "b.json"); await p.waitForTimeout(400); await p.reload(); assert.deepEqual(await state(p), a);
  await tab(p, "more"); await p.click("#erase"); await p.click("#box .main"); await rest(p); assert.ok((await state(p)).team.sample);
  await p.setInputFiles("#openFile", dir + "b.json"); await p.waitForSelector("#roster-view:not([hidden])"); assert.deepEqual(await state(p), a);
});
await check("strange files are refused or cleaned", async () => {
  await tab(p, "more"); const a = await state(p);
  for (const bad of ["not json", "[]", '{"wendee":1}', '{"team":{"shifts":[],"people":[]},"months":{},"at":"2027-01"}']) { writeFileSync(dir + "x.json", bad); await p.setInputFiles("#openFile", dir + "x.json"); await p.waitForSelector("#toast:has-text('ไม่ใช่ไฟล์')"); assert.deepEqual(await state(p), a); await p.evaluate(() => { document.querySelector("#toast").hidden = true; }); }
  const w = JSON.parse(readFileSync(dir + "b.json")); w.team.people[0].id = "__proto__"; w.team.people[1].name = "<b>x</b>".repeat(20); w.team.shifts[0].from = 1e9; w.team.need[0].n = ["a", -5, 1e9]; w.team.rules.run = "x"; w.months["2027-13"] = {}; w.months[w.at].cells["p3:99"] = { leave: true }; w.months[w.at].cells["p3:2"] = { lock: "zz" }; writeFileSync(dir + "x.json", JSON.stringify(w)); await p.setInputFiles("#openFile", dir + "x.json"); await p.waitForSelector("#roster-view:not([hidden])");
  const s = await state(p); assert.ok(s.team.people.every((q) => /^[\w-]+$/.test(q.id) && q.name.length <= 40)); assert.ok(!("p3:99" in s.cells) && !("p3:2" in s.cells)); assert.equal(({}).polluted, undefined); assert.equal(await p.locator("#grid b").count(), 0);
});
assert.deepEqual(p.problems, []); assert.deepEqual(p.asked, []);

await check("keyboard only: arrows, Enter, Escape", async () => {
  const q = await open(); await rest(q); await q.locator("#c0_0").focus(); await q.keyboard.press("ArrowDown"); await q.keyboard.press("ArrowRight"); await q.keyboard.press("Enter"); assert.ok(await q.isVisible("#box")); assert.match(await q.textContent("#box h3"), /นุ่น/); await q.keyboard.press("Escape"); assert.equal(await q.evaluate(() => document.activeElement.id), "c1_1"); assert.deepEqual(q.problems, []);
});
await check("phone: no sideways scrolling of the page, big enough buttons, names for all controls", async () => {
  const q = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "en-US", timezoneId: "Europe/London" }); await rest(q); assert.match(await news(q), /Every place is filled/);
  for (const v of ["roster", "team", "rules", "more"]) {
    await tab(q, v); assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v);
    const small = await q.evaluate(() => [...document.querySelectorAll("button, input, select, textarea, summary")].filter((e) => e.checkVisibility() && !e.closest("#grid") && e.type !== "file" && e.type !== "checkbox" && e.getBoundingClientRect().height < 37).map((e) => e.outerHTML.slice(0, 80))); assert.deepEqual(small, []);
    const nameless = await q.evaluate(() => [...document.querySelectorAll("button, input, select, textarea")].filter((e) => e.checkVisibility() && !(e.ariaLabel || e.textContent.trim() || (e.labels && e.labels.length))).map((e) => e.outerHTML.slice(0, 90))); assert.deepEqual(nameless, []);
  }
  await tab(q, "roster"); await q.tap("#c1_2"); const b = await q.locator("#box").boundingBox(); assert.ok(b.y + b.height > 800); assert.deepEqual(q.problems, []);
});
await check("changes while the app is still planning: nothing is lost, nothing old comes back", async () => {
  const q = await open(); await q.waitForFunction(() => draft, null, { timeout: 20000 }); await tab(q, "team"); await q.click("#people tbody tr:nth-child(1) .chips:not(.not) button"); await tab(q, "roster"); const a = await state(q); assert.ok(a.roster && !a.team.sample); await q.waitForTimeout(1500); assert.deepEqual(await state(q), a);
  await q.click("#make"); await q.waitForFunction(() => draft, null, { timeout: 20000 }); await q.click("#undo"); const b = await state(q); assert.deepEqual(b, a); await q.waitForTimeout(1500); assert.deepEqual(await state(q), b);
  await q.click("#lang"); assert.deepEqual((await state(q)).team, a.team); assert.deepEqual(q.problems, []);
});
await check("stopping early keeps the roster found so far", async () => { const q = await open(); await q.waitForFunction(() => document.querySelector("#stop").textContent.includes("พอแล้ว"), null, { timeout: 20000 }); await q.click("#stop"); await rest(q); assert.equal((await state(q)).wrong, 0); assert.match(await news(q), /ครบทุกช่อง/); });
await check("without workers and without storage it still works", async () => { const q = await open({}, () => { delete window.Worker; Object.defineProperty(window, "localStorage", { get() { throw new Error("no"); } }); }); await rest(q); await q.waitForSelector("#news.good", { timeout: 60000 }); assert.equal((await state(q)).wrong, 0); assert.deepEqual(q.problems, []); });
await check("English and dark", async () => { const q = await open({ locale: "en-GB", timezoneId: "Europe/London", colorScheme: "dark" }); await rest(q); const text = await q.evaluate(() => document.body.innerText); assert.ok(!/[ก-๙]/.test(text.replace("ภาษาไทย", "")), text.match(/.{0,20}[ก-๙]+.{0,20}/)?.[0]); assert.deepEqual(q.problems, []); });
await browser.close(); console.log("all good");

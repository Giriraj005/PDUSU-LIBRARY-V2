import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import { isAllowedBrowserRequest, resolveOfficialFormUrl } from "./security.js";

const sessions = new Map();
const SESSION_TTL_MS = 4 * 60 * 1000;
const MAX_SESSIONS = 2;
const BROWSER_ARGS = ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"];
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36";
const CAPTCHA_INPUTS = ["#txtCaptcha", 'input[name="txtCaptcha"]', 'input[id*="captcha" i]', 'input[name*="captcha" i]'];
const CAPTCHA_IMAGES = ["#imgCaptcha", 'img[id*="captcha" i]', 'img[src*="captcha" i]', 'img[alt*="captcha" i]'];
const DOB_INPUTS = ["#txtDOB", "#txtDateOfBirth", "#txtBirthDate", 'input[name*="DOB" i]', 'input[id*="Birth" i]', 'input[placeholder*="DD/MM/YYYY" i]'];
const clean = (value) => String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
const normalize = (value) => clean(value).toUpperCase().replace(/&/g, "AND").replace(/[^A-Z0-9]+/g, "");

async function openPage(formUrl, allowImages = true) {
  const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, userAgent: USER_AGENT });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (!isAllowedBrowserRequest(req.url(), formUrl, req.isNavigationRequest()) ||
        (!allowImages && req.resourceType() === "image")) return route.abort();
    return route.continue();
  });
  return { browser, page };
}

async function navigate(page, formUrl) {
  await page.goto(formUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForSelector("select", { timeout: 30000 });
}

async function firstVisible(page, selectors) {
  for (const selector of selectors) {
    const loc = page.locator(selector).first();
    if (await loc.isVisible().catch(() => false)) return loc;
  }
  return null;
}

async function fillDob(page, dob) {
  if (!dob) return;
  const field = await firstVisible(page, DOB_INPUTS);
  if (field) {
    await field.fill(dob).catch(async () => {
      await field.evaluate((el, value) => { el.removeAttribute("readonly"); el.value = value; }, dob);
      await field.dispatchEvent("input");
      await field.dispatchEvent("change");
    });
  }
}

async function fillFields(page, params) {
  const year = await firstVisible(page, ["#DDL_RESULT", 'select[name="DDL_RESULT"]', "select"]);
  if (!year) throw new Error("Result year selector was not found.");
  const options = await year.locator("option").evaluateAll((nodes) => nodes.map((n) => ({ value: n.value, label: (n.textContent || "").trim() })));
  const target = normalize(params.yearPart);
  const selected = options.find((x) => normalize(x.label) === target || normalize(x.value) === target) ||
    options.find((x) => { const value = normalize(x.label + " " + x.value); return value.includes(target) || target.includes(value); });
  if (!selected) throw new Error("The selected result option is not available on the official portal.");
  await year.selectOption(selected.value);
  await year.dispatchEvent("change");

  const allSelects = await page.locator("select").evaluateAll((nodes) => nodes.map((n, i) => ({
    i, id: n.id, name: n.name, options: Array.from(n.options).map((o) => ({ value: o.value, label: (o.textContent || "").trim() }))
  })));
  const typeSelect = allSelects.find((s) => {
    const hay = (s.id + " " + s.name + " " + s.options.map((o) => o.label + " " + o.value).join(" ")).toLowerCase();
    return hay.includes("main") || hay.includes("reval") || hay.includes("supp") || hay.includes("result type");
  });
  let typeSelection = null;
  if (typeSelect) {
    const wanted = normalize(params.resultType || "MAIN");
    const match = typeSelect.options.find((o) => normalize(o.label) === wanted || normalize(o.value) === wanted) ||
      typeSelect.options.find((o) => normalize(o.label).includes(wanted) || normalize(o.value).includes(wanted));
    if (match) {
      const selector = typeSelect.id ? "#" + typeSelect.id : typeSelect.name ? 'select[name="' + typeSelect.name + '"]' : "select >> nth=" + typeSelect.i;
      await page.locator(selector).selectOption(match.value);
      await page.locator(selector).dispatchEvent("change");
      typeSelection = { label: match.label, value: match.value };
    }
  }

  const filled = [];
  const selectors = ["#txtfromNo", 'input[name="txtfromNo"]', "#txtFromNo", 'input[name="txtFromNo"]',
    "#txttoNo", 'input[name="txttoNo"]', "#txtToNo", 'input[name="txtToNo"]', "#txtRollNo",
    'input[name="txtRollNo"]', 'input[id*="Roll" i]', 'input[name*="Roll" i]', 'input[type="text"]'];
  const seen = new Set();
  for (const selector of selectors) {
    const loc = page.locator(selector);
    for (let i = 0; i < await loc.count().catch(() => 0); i++) {
      const field = loc.nth(i);
      if (!(await field.isVisible().catch(() => false))) continue;
      const identity = (await field.getAttribute("id").catch(() => "")) + "|" + (await field.getAttribute("name").catch(() => "")) + "|" + i;
      const descriptor = identity + " " + (await field.getAttribute("placeholder").catch(() => ""));
      if (seen.has(identity) || /captcha|dob|birth|date/i.test(descriptor)) continue;
      seen.add(identity);
      await field.fill(params.rollNo);
      filled.push(identity);
    }
  }
  if (!filled.length) throw new Error("Roll number input was not found.");
  await fillDob(page, params.dob);
  return { selectedLabel: selected.label, selectedValue: selected.value, resultType: typeSelection, rollFieldsFilled: filled.length };
}

async function hasCaptcha(page) { return Boolean(await firstVisible(page, CAPTCHA_INPUTS)); }
async function getCaptchaImage(page) {
  const image = await firstVisible(page, CAPTCHA_IMAGES);
  if (image) {
    try { return { imageBase64: (await image.screenshot({ type: "png" })).toString("base64"), fullPage: false }; }
    catch {}
  }
  return { imageBase64: (await page.screenshot({ type: "png", fullPage: true })).toString("base64"), fullPage: true };
}

async function submit(page, text = "") {
  if (text) {
    const captcha = await firstVisible(page, CAPTCHA_INPUTS);
    if (!captcha) throw new Error("CAPTCHA field is no longer present.");
    await captcha.fill(text);
  }
  const button = await firstVisible(page, ["#btnSave", 'input[name="btnSave"]', 'input[type="submit"]',
    'button[type="submit"]', 'input[value*="Show" i]', 'input[value*="Result" i]', 'button:has-text("Show")']);
  if (!button) throw new Error("Result submit button was not found.");
  await Promise.all([page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {}), button.click({ force: true })]);
  await page.waitForTimeout(1800);
}
async function inspect(page, rollNo) {
  const text = clean(await page.locator("body").innerText().catch(() => ""));
  const lower = text.toLowerCase();
  const captcha = await hasCaptcha(page);
  const captchaFailed = ["invalid captcha", "wrong captcha", "incorrect captcha", "captcha mismatch"].some((s) => lower.includes(s));
  const notFound = ["record not found", "no record found", "result not found", "invalid roll number"].some((s) => lower.includes(s));
  const terms = ["student name", "father", "mother", "roll no", "subject", "marks", "obtained", "total", "sgpa", "cgpa"];
  const hits = terms.filter((s) => lower.includes(s)).length + (lower.includes(String(rollNo).toLowerCase()) ? 2 : 0);
  const resultFound = !captcha && !captchaFailed && !notFound && hits >= 4 && text.length > 180;
  return { text, resultFound, needsHuman: captcha || captchaFailed,
    resultStatus: captchaFailed ? "captcha_failed" : captcha ? "captcha_required" : resultFound ? "result_found" : notFound ? "not_found" : "unknown",
    reason: captchaFailed ? "captcha_failed" : captcha ? "captcha_required" : notFound ? "not_found" : resultFound ? "result_found" : "no_clear_result_signature" };
}
function buildResult(params, selected, state, durationMs, captchaMode = "skip", attempts = 1) {
  return { success: true, rollNo: params.rollNo, yearPart: params.yearPart, resultType: params.resultType, formUrl: params.formUrl,
    resultFound: state.resultFound, resultStatus: state.resultStatus, reason: state.reason, needsHuman: state.needsHuman,
    selected: selected || {}, marksSummary: state.needsHuman ? "" : state.text.slice(0, 3500),
    textPreview: state.text.slice(0, 3500), screenshotBase64: null, durationMs };
}

export async function fetchOptionsWithBrowser({ url }) {
  const formUrl = resolveOfficialFormUrl(url);
  const opened = await openPage(formUrl, false);
  try {
    await navigate(opened.page, formUrl);
    const selects = await opened.page.locator("select").evaluateAll((nodes) => nodes.map((n, i) => ({
      index: i, id: n.id || "", name: n.name || "",
      options: Array.from(n.options).map((o) => ({ value: o.value, label: (o.textContent || "").trim() })).filter((o) => o.value || o.label)
    })));
    return { success: true, url: formUrl, finalUrl: opened.page.url(), selects };
  } finally { await opened.browser.close().catch(() => {}); }
}

export async function fetchResultWithBrowser(input) {
  const params = { ...input, formUrl: resolveOfficialFormUrl(input.formUrl) };
  const started = Date.now();
  const opened = await openPage(params.formUrl, true);
  try {
    await navigate(opened.page, params.formUrl);
    const selected = await fillFields(opened.page, params);
    if (await hasCaptcha(opened.page)) {
      return buildResult(params, selected, { resultFound: false, needsHuman: true, resultStatus: "captcha_required", reason: "captcha_required", text: "" }, Date.now() - started);
    }
    await submit(opened.page);
    return buildResult(params, selected, await inspect(opened.page, params.rollNo), Date.now() - started);
  } catch { return { success: false, error: "Official result lookup failed." }; }
  finally { await opened.browser.close().catch(() => {}); }
}

function touch(session) {
  clearTimeout(session.timer);
  session.timer = setTimeout(() => { void closeCaptchaSession(session.id); }, SESSION_TTL_MS);
  session.timer.unref?.();
}
export async function closeCaptchaSession(id) {
  const session = sessions.get(id);
  if (!session) return { closed: false };
  sessions.delete(id);
  clearTimeout(session.timer);
  await session.browser.close().catch(() => {});
  return { closed: true };
}
export async function startCaptchaSession(input) {
  const params = { ...input, formUrl: resolveOfficialFormUrl(input.formUrl) };
  if (sessions.size >= MAX_SESSIONS) return { state: "busy", error: "All manual CAPTCHA sessions are in use." };
  const opened = await openPage(params.formUrl, true);
  const session = { id: randomUUID(), browser: opened.browser, page: opened.page, params, startedAt: Date.now(), timer: null, selected: null, attempts: 1 };
  try {
    await navigate(session.page, params.formUrl);
    session.selected = await fillFields(session.page, params);
    if (!(await hasCaptcha(session.page))) {
      await submit(session.page);
      const result = buildResult(params, session.selected, await inspect(session.page, params.rollNo), Date.now() - session.startedAt);
      await opened.browser.close();
      return { state: "done", result };
    }
    const imageBase64 = await getCaptchaImage(session.page);
    if (!imageBase64) throw new Error("CAPTCHA image was not found.");
    sessions.set(session.id, session);
    touch(session);
    return { state: "awaiting_captcha", sessionId: session.id, imageBase64, fullPage: false };
  } catch (error) { await opened.browser.close().catch(() => {}); throw error; }
}
export async function submitCaptchaSession({ sessionId, text }) {
  const session = sessions.get(sessionId);
  if (!session) return { state: "expired" };
  touch(session);
  await submit(session.page, text);
  const state = await inspect(session.page, session.params.rollNo);
  if (state.needsHuman) {
    session.attempts += 1;
    await session.page.reload({ waitUntil: "domcontentloaded" });
    session.selected = await fillFields(session.page, session.params);
    const imageBase64 = await getCaptchaImage(session.page);
    if (!imageBase64) { await closeCaptchaSession(sessionId); return { state: "expired" }; }
    return { state: "captcha_rejected", sessionId, reason: state.reason, imageBase64, fullPage: false };
  }
  const result = buildResult(session.params, session.selected, state, Date.now() - session.startedAt, "session", session.attempts);
  await closeCaptchaSession(sessionId);
  return { state: "done", result };
}

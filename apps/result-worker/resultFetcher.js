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
  const dialogs = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    dialog.accept().catch(() => {});
  });
  page.setDefaultTimeout(30000);
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (!isAllowedBrowserRequest(request.url(), formUrl, request.isNavigationRequest()) ||
        (!allowImages && request.resourceType() === "image")) return route.abort();
    return route.continue();
  });
  return { browser, page, dialogs };
}

async function navigate(page, formUrl) {
  await page.goto(formUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForSelector("select", { timeout: 30000 });
}

async function firstVisible(page, selectors) {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if (await locator.isVisible().catch(() => false)) return locator;
  }
  return null;
}

async function fillDob(page, dob) {
  if (!dob) return;
  const field = await firstVisible(page, DOB_INPUTS);
  if (!field) return;
  await field.fill(dob).catch(async () => {
    await field.evaluate((element, value) => { element.removeAttribute("readonly"); element.value = value; }, dob);
    await field.dispatchEvent("input");
    await field.dispatchEvent("change");
  });
}

async function fillFields(page, params) {
  const year = await firstVisible(page, ["#DDL_RESULT", 'select[name="DDL_RESULT"]', "select"]);
  if (!year) throw new Error("Result year selector was not found.");
  const options = await year.locator("option").evaluateAll((nodes) => nodes.map((node) => ({
    value: node.value, label: (node.textContent || "").trim()
  })));
  const target = normalize(params.yearPart);
  const selected = options.find((option) => normalize(option.label) === target || normalize(option.value) === target) ||
    options.find((option) => {
      const candidate = normalize(option.label + " " + option.value);
      return candidate.includes(target) || target.includes(candidate);
    });
  if (!selected) throw new Error("The selected result option is not available on the official portal.");
  await year.selectOption(selected.value);
  await year.dispatchEvent("change");

  const yearIndex = await year.evaluate((element) => Array.from(document.querySelectorAll("select")).indexOf(element));
  const allSelects = await page.locator("select").evaluateAll((nodes) => nodes.map((node, index) => ({
    index, id: node.id || "", name: node.name || "",
    options: Array.from(node.options).map((option) => ({ value: option.value, label: (option.textContent || "").trim() }))
  })));
  const typeSelect = allSelects.find((item) => {
    if (item.index === yearIndex) return false;
    const content = (item.id + " " + item.name + " " + item.options.map((option) => option.label + " " + option.value).join(" ")).toLowerCase();
    return content.includes("resulttype") || content.includes("result type") || content.includes("reval") || content.includes("supp");
  });
  let typeSelection = null;
  if (typeSelect) {
    const wanted = normalize(params.resultType || "MAIN");
    const aliases = wanted === "REVAL" ? ["REVAL", "REVALUATION"] :
      wanted === "SUPPLEMENTARY" ? ["SUPPLEMENTARY", "SUPP", "SUPLEMENTARY"] :
      wanted === "SPECIAL" ? ["SPECIAL"] : ["MAIN", "REGULAR"];
    const match = typeSelect.options.find((option) => aliases.some((alias) => normalize(option.label) === alias || normalize(option.value) === alias)) ||
      typeSelect.options.find((option) => aliases.some((alias) => normalize(option.label).includes(alias) || normalize(option.value).includes(alias)));
    if (match) {
      const selector = typeSelect.id ? "#" + typeSelect.id : typeSelect.name ? 'select[name="' + typeSelect.name + '"]' : "select >> nth=" + typeSelect.index;
      await page.locator(selector).selectOption(match.value);
      await page.locator(selector).dispatchEvent("change");
      typeSelection = { label: match.label, value: match.value };
    }
  }

  const selectors = ["#txtfromNo", 'input[name="txtfromNo"]', "#txtFromNo", 'input[name="txtFromNo"]',
    "#txttoNo", 'input[name="txttoNo"]', "#txtToNo", 'input[name="txtToNo"]', "#txtRollNo",
    'input[name="txtRollNo"]', 'input[id*="Roll" i]', 'input[name*="Roll" i]', 'input[type="text"]'];
  const filled = [];
  const seen = new Set();
  for (const selector of selectors) {
    const locator = page.locator(selector);
    const count = await locator.count().catch(() => 0);
    for (let index = 0; index < count; index++) {
      const field = locator.nth(index);
      if (!(await field.isVisible().catch(() => false))) continue;
      const id = await field.getAttribute("id").catch(() => "");
      const name = await field.getAttribute("name").catch(() => "");
      const placeholder = await field.getAttribute("placeholder").catch(() => "");
      const identity = id + "|" + name + "|" + index;
      if (seen.has(identity) || /captcha|dob|birth|date/i.test(identity + " " + placeholder)) continue;
      seen.add(identity);
      await field.fill(params.rollNo);
      filled.push(identity);
    }
  }
  if (!filled.length) throw new Error("Roll number input was not found.");
  await fillDob(page, params.dob);
  return { selectedLabel: selected.label, selectedValue: selected.value, resultType: typeSelection, rollFieldsFilled: filled.length };
}

async function hasCaptcha(page) {
  if (await firstVisible(page, CAPTCHA_INPUTS)) return true;
  return Boolean(await firstVisible(page, CAPTCHA_IMAGES));
}

async function getCaptchaImage(page) {
  const image = await firstVisible(page, CAPTCHA_IMAGES);
  if (image) {
    try { return { imageBase64: (await image.screenshot({ type: "png" })).toString("base64"), fullPage: false }; }
    catch {}
  }
  return { imageBase64: (await page.screenshot({ type: "png", fullPage: true })).toString("base64"), fullPage: true };
}

async function submit(page, captchaText = "") {
  if (captchaText) {
    const captcha = await firstVisible(page, CAPTCHA_INPUTS);
    if (!captcha) throw new Error("CAPTCHA field is no longer present.");
    await captcha.fill(captchaText);
  }
  const button = await firstVisible(page, ["#btnSave", 'input[name="btnSave"]', 'input[type="submit"]',
    'button[type="submit"]', 'input[value*="Show" i]', 'input[value*="Result" i]', 'button:has-text("Show")']);
  if (!button) throw new Error("Result submit button was not found.");
  await Promise.all([
    page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {}),
    button.click({ force: true })
  ]);
  await page.waitForTimeout(1800);
}

function detectCaptchaError(text) {
  const lower = String(text || "").toLowerCase();
  return ["invalid captcha", "wrong captcha", "incorrect captcha", "captcha mismatch",
    "captcha does not match", "captcha not match", "captcha is required", "captcha required",
    "enter captcha", "enter the captcha"].find((phrase) => lower.includes(phrase)) || "";
}

function detectNotFound(text) {
  const lower = String(text || "").toLowerCase();
  return ["record not found", "no record found", "result not found", "invalid roll number",
    "wrong roll number", "result not declared", "no record", "not found"].find((phrase) => lower.includes(phrase)) || "";
}

function extractUsefulLines(text) {
  const lines = String(text || "").split(/\n|\r|\|/).map(clean).filter(Boolean);
  const useful = lines.filter((line) => {
    const lower = line.toLowerCase();
    return ["student", "name", "father", "mother", "roll", "enrol", "subject", "paper",
      "marks", "max", "min", "obt", "total", "result", "sgpa", "cgpa", "pass", "fail", "promoted"]
      .some((term) => lower.includes(term));
  });
  return [...new Set(useful)].slice(0, 120);
}

async function inspect(page, rollNo, dialogs = []) {
  const bodyText = clean(await page.locator("body").innerText().catch(() => ""));
  const tableText = clean(await page.locator("table").evaluateAll((tables) =>
    tables.map((table) => table.innerText || "").filter(Boolean).join("\n\n")
  ).catch(() => ""));
  const dialogText = clean(dialogs.splice(0).join(" "));
  const text = clean([bodyText, tableText, dialogText].filter(Boolean).join("\n\n"));
  const lower = text.toLowerCase();
  const captchaPresent = await hasCaptcha(page);
  const captchaError = detectCaptchaError(text);
  const notFound = detectNotFound(text);
  const terms = ["student name", "father", "mother", "roll no", "rollno", "enrollment",
    "subject", "paper", "marks", "obtained", "total", "result", "sgpa", "cgpa", "pass", "fail", "promoted"];
  const hits = terms.filter((term) => lower.includes(term)).length +
    (rollNo && lower.includes(String(rollNo).toLowerCase()) ? 2 : 0);
  const resultOnlyHits = ["student name", "father", "mother", "obtained", "sgpa", "cgpa", "marks", "enrollment"]
    .filter((term) => lower.includes(term)).length;
  let resultStatus = "unknown";
  let reason = "no clear result signature";
  let resultFound = false;
  if (captchaError) { resultStatus = "captcha_failed"; reason = captchaError; }
  else if (notFound) { resultStatus = "not_found"; reason = notFound; }
  else if (captchaPresent && resultOnlyHits < 2) { resultStatus = "captcha_required"; reason = "captcha_required"; }
  else if (hits >= 4 && text.length > 180) { resultStatus = "result_found"; resultFound = true; reason = "strong result signals: " + hits; }
  else if (lower.includes("select year part") && lower.includes("examination result") && hits < 4) {
    resultStatus = "form_returned"; reason = "form returned after submit";
  }
  return {
    text, resultFound,
    needsHuman: resultStatus === "captcha_required" || resultStatus === "captcha_failed",
    resultStatus, reason
  };
}

function buildResult(params, selected, state, durationMs, captchaMode = "skip", attempts = 1) {
  const usefulLines = state.needsHuman ? [] : extractUsefulLines(state.text);
  return {
    success: true, rollNo: params.rollNo, yearPart: params.yearPart, resultType: params.resultType,
    formUrl: params.formUrl, resultFound: state.resultFound, resultStatus: state.resultStatus,
    reason: state.reason, needsHuman: state.needsHuman, captcha: { mode: captchaMode, attempts },
    selected: selected || {},
    marksSummary: usefulLines.length ? usefulLines.join("\n") : state.needsHuman ? "" : state.text.slice(0, 3500),
    textPreview: state.text.slice(0, 3500), screenshotBase64: null, durationMs
  };
}

export async function fetchOptionsWithBrowser({ url }) {
  const formUrl = resolveOfficialFormUrl(url);
  const opened = await openPage(formUrl, false);
  try {
    await navigate(opened.page, formUrl);
    const selects = await opened.page.locator("select").evaluateAll((nodes) => nodes.map((node, index) => ({
      index, id: node.id || "", name: node.name || "",
      options: Array.from(node.options).map((option) => ({ value: option.value, label: (option.textContent || "").trim() }))
        .filter((option) => option.value || option.label)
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
      return buildResult(params, selected, {
        resultFound: false, needsHuman: true, resultStatus: "captcha_required",
        reason: "captcha_required", text: ""
      }, Date.now() - started);
    }
    await submit(opened.page);
    return buildResult(params, selected, await inspect(opened.page, params.rollNo, opened.dialogs), Date.now() - started);
  } catch {
    return { success: false, error: "Official result lookup failed." };
  } finally { await opened.browser.close().catch(() => {}); }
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
  const session = {
    id: randomUUID(), browser: opened.browser, page: opened.page, dialogs: opened.dialogs,
    params, startedAt: Date.now(), timer: null, selected: null, attempts: 1
  };
  try {
    await navigate(session.page, params.formUrl);
    session.selected = await fillFields(session.page, params);
    if (!(await hasCaptcha(session.page))) {
      await submit(session.page);
      const result = buildResult(params, session.selected,
        await inspect(session.page, params.rollNo, session.dialogs),
        Date.now() - session.startedAt, "session", session.attempts);
      await opened.browser.close().catch(() => {});
      return { state: "done", result };
    }
    const image = await getCaptchaImage(session.page);
    if (!image.imageBase64) throw new Error("CAPTCHA image was not found.");
    sessions.set(session.id, session);
    touch(session);
    return { state: "awaiting_captcha", sessionId: session.id, imageBase64: image.imageBase64, fullPage: image.fullPage };
  } catch (error) {
    await opened.browser.close().catch(() => {});
    throw error;
  }
}

export async function submitCaptchaSession({ sessionId, text }) {
  const session = sessions.get(sessionId);
  if (!session) return { state: "expired" };
  touch(session);
  await submit(session.page, text);
  const state = await inspect(session.page, session.params.rollNo, session.dialogs);
  if (state.needsHuman) {
    session.attempts += 1;
    await session.page.reload({ waitUntil: "domcontentloaded" });
    session.selected = await fillFields(session.page, session.params);
    const image = await getCaptchaImage(session.page);
    if (!image.imageBase64) { await closeCaptchaSession(sessionId); return { state: "expired" }; }
    return { state: "captcha_rejected", sessionId, reason: state.reason, imageBase64: image.imageBase64, fullPage: image.fullPage };
  }
  const result = buildResult(session.params, session.selected, state,
    Date.now() - session.startedAt, "session", session.attempts);
  await closeCaptchaSession(sessionId);
  return { state: "done", result };
}

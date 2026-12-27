import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("workspace manifest is private and includes web and worker workspaces", async () => {
  const pkg = JSON.parse(await source("package.json"));
  assert.equal(pkg.private, true);
  assert.deepEqual(pkg.workspaces, ["apps/*", "packages/*"]);
});

test("the existing Firebase project is the configured default", async () => {
  const client = await source("apps/web/src/lib/firebase/client.ts");
  const admin = await source("apps/web/src/lib/firebase/admin.ts");
  assert.match(client, /giriraj-pareek/);
  assert.match(admin, /FIREBASE_PROJECT_ID/);
  assert.match(admin, /FIREBASE_SERVICE_ACCOUNT_JSON/);
});

test("Firebase Storage is not configured or used", async () => {
  const env = await source(".env.example");
  const pkg = await source("apps/web/package.json");
  assert.doesNotMatch(env, /FIREBASE_STORAGE_BUCKET|NEXT_PUBLIC_FIREBASE_STORAGE/);
  assert.doesNotMatch(pkg, /firebase\/storage/);
});

test("admin access requires server-verified claims or a server-side allowlist", async () => {
  const auth = await source("apps/web/src/lib/auth/require-admin.ts");
  const route = await source("apps/web/src/app/api/admin/access/route.ts");
  assert.match(auth, /token\.admin === true/);
  assert.match(auth, /ADMIN_EMAIL/);
  assert.match(route, /requireAdmin/);
  assert.doesNotMatch(auth, /users\.role|isAdmin\s*===\s*true/);
});

test("legacy collection names are preserved without a second database", async () => {
  const collections = await source("apps/web/src/lib/legacy/collections.ts");
  for (const name of ["users", "books", "bookAssets", "purchases", "result_registrations", "result_queue", "result_outputs"]) {
    assert.ok(collections.includes('"' + name + '"'), "missing legacy collection " + name);
  }
});

test("public library endpoint exposes only validated YouTube links and published entries", async () => {
  const route = await source("apps/web/src/app/api/library/books/route.ts");
  assert.match(route, /published !== false/);
  assert.match(route, /archived !== true/);
  assert.match(route, /youtubeUrl/);
  assert.match(route, /youtube-nocookie\.com/);
  assert.match(route, /parsed\.protocol === "https:"/);
  assert.match(route, /hasVideo: Boolean\(youtubeUrl\)/);
  assert.doesNotMatch(route, /driveUrl|bookAssets/);
});

test("worker boundary documents reuse of the existing service and header authentication", async () => {
  const worker = await source("apps/result-worker/README.md");
  assert.match(worker, /already-deployed legacy result worker/i);
  assert.match(worker, /x-worker-secret/);
  assert.match(worker, /manual admin handling/i);
  assert.match(worker, /Do not create or deploy a replacement worker/i);
});

test("captured payment fulfillment revalidates order integrity inside its transaction", async () => {
  const fulfill = await source("apps/web/src/modules/payments/fulfill.ts");
  const verify = await source("apps/web/src/app/api/payments/verify/route.ts");
  const webhook = await source("apps/web/src/app/api/payments/webhook/route.ts");
  assert.match(fulfill, /freshOrder\.razorpayOrderId/);
  assert.match(fulfill, /freshOrder\.finalAmountPaisa/);
  assert.match(fulfill, /freshOrder\.currency/);
  assert.match(fulfill, /freshOrder\.status/);
  assert.match(fulfill, /runTransaction/);
  assert.match(verify, /timingSafeEqual/);
  assert.match(verify, /payment\.status !== "captured"/);
  assert.match(webhook, /timingSafeEqual/);
  assert.match(webhook, /payment\.status !== "captured"/);
});

test("result-alert registration is authenticated, rate-limited and bound to an account", async () => {
  const route = await source("apps/web/src/app/api/result-alerts/register/route.ts");
  assert.match(route, /verifyRequestIdToken/);
  assert.match(route, /apiAttemptLimits/);
  assert.match(route, /ownerUid: token\.uid/);
  assert.match(route, /consentWhatsAppResult/);
  assert.doesNotMatch(route, /body\.formUrl/);
});

test("result WhatsApp retries are cron-authenticated, consent-gated, leased and bounded", async () => {
  const route = await source("apps/web/src/app/api/result-alerts/notifications/process/route.ts");
  assert.match(route, /RESULT_CRON_SECRET/);
  assert.match(route, /timingSafeEqual/);
  assert.ok(route.includes(String.raw`replace(/^Bearer\s+/i`));
  assert.match(route, /consentWhatsAppResult === true/);
  assert.match(route, /consentTelegramGroup === true/);
  assert.match(route, /runTransaction/);
  assert.match(route, /studentWhatsApp/);
  assert.match(route, /studentTelegram/);
  assert.match(route, /dead_letter/);
  assert.match(route, /result26/);
  assert.match(route, /outputs\.where\(field\.status/);
  assert.match(route, /claimDelivery/);
  assert.match(route, /approvedOfficialResultUrl/);
  assert.match(route, /sendStudentResultTelegram/);
  assert.match(route, /sendStudentResultWhatsApp/);
  assert.match(route, /parsed\.protocol !== "https:"/);
  assert.match(route, /parsed\.hostname !== "result26\.shekhauniexam\.in"/);
  assert.match(route, /replace\(\/\^Bearer/);
  assert.doesNotMatch(route, /export async function GET/);
});

test("WhatsApp only uses template fallback for the explicit 24-hour-window rejection", async () => {
  const sender = await source("apps/web/src/modules/notifications/whatsapp.ts");
  assert.match(sender, /WhatsAppDeliveryError/);
  assert.match(sender, /freeformError/);
  assert.match(sender, /131047/);
  assert.match(sender, /ambiguous/);
});

test("worker failures are never reported as a confirmed missing result", async () => {
  const route = await source("apps/web/src/app/api/result-alerts/process/route.ts");
  assert.match(route, /transport\/worker error is not evidence/i);
  assert.match(route, /claim\.attempts >= 5 \? "failed" : "failed_retrying"/);
  assert.match(route, /const finalStatus = claim\.attempts >= 5 \? "failed" : "failed_retrying"/);
});

test("result-alert status cannot be looked up by public roll number", async () => {
  const route = await source("apps/web/src/app/api/result-alerts/status/route.ts");
  assert.match(route, /ownerUid !== token\.uid/);
  assert.doesNotMatch(route, /searchParams\.get\("rollNo"\)/);
  assert.match(route, /Cache-Control.*no-store/);
});

test("result options accept only approved university hosts", async () => {
  const options = await source("apps/web/src/modules/result-alerts/options.ts");
  assert.match(options, /result26\.shekhauniexam\.in/);
  assert.match(options, /shekhauniexam\.in/);
  assert.match(options, /parsed\.protocol !== "https:"/);
});

test("secure library content is token-gated and uses existing entitlement collections", async () => {
  const route = await source("apps/web/src/app/api/library/content/route.ts");
  assert.match(route, /verifyRequestIdToken/);
  for (const name of ["purchases", "manualAccess", "manualPaidAccess", "ytAccessGrants"]) assert.ok(route.includes(name));
  assert.match(route, /published === false/);
  assert.match(route, /assertAllowedUrl/);
  assert.match(route, /Content-Length/);
  assert.doesNotMatch(route, /request\.json/);
});

test("book, combo and unit-bundle order prices are resolved from server-owned legacy records", async () => {
  const route = await source("apps/web/src/app/api/payments/order/route.ts");
  const fulfill = await source("apps/web/src/modules/payments/fulfill.ts");
  assert.match(route, /collection\(LEGACY_COLLECTIONS\.books\)/);
  assert.match(route, /LEGACY_COLLECTIONS\.combos/);
  assert.match(route, /itemType === "book"/);
  assert.match(route, /itemType === "combo"/);
  assert.match(route, /itemType === "unitBundle"/);
  assert.match(route, /const bundlePrice = Math\.max\(total - 5, unitBooks\.length \* 5\)/);
  assert.match(route, /existingEntitlement/);
  assert.match(route, /validPrice\(book\.price\)/);
  assert.match(route, /book\.hasSecureAsset !== true/);
  assert.match(route, /validPrice\(combo\.price\)/);
  assert.match(route, /book\.hasSecureAsset === true/);
  const offers = await source("apps/web/src/app/api/library/offers/route.ts");
  assert.match(offers, /doc\.data\(\)\.hasSecureAsset === true/);
  const contentRoute = await source("apps/web/src/app/api/library/content/route.ts");
  assert.match(contentRoute, /Array\.isArray\(purchase\.bookIds\)/);
  assert.match(contentRoute, /purchase\.bookIds\.map\(String\)\.includes\(bookId\)/);
  assert.doesNotMatch(route, /body\.price|body\.bookIds|body\.unitBookIds/);
  assert.match(fulfill, /freshOrder\.isCombo === true/);
  assert.match(fulfill, /freshOrder\.isUnitBundle === true/);
  assert.match(fulfill, /unitBookIds/);
  assert.match(fulfill, /bookIds/);
});


test("payment reconciliation is secret-protected, bounded and only fulfills captured matching payments", async () => {
  const route = await source("apps/web/src/app/api/payments/reconcile/route.ts");
  assert.match(route, /PAYMENT_RECONCILIATION_SECRET/);
  assert.match(route, /timingSafeEqual/);
  assert.match(route, /status", "in", \["created", "authorized"\]/);
  assert.match(route, /createdAt/);
  assert.match(route, /limit\(50\)/);
  assert.match(route, /slice\(0, 10\)/);
  assert.match(route, /payment\.status === "captured"/);
  assert.match(route, /payment\.order_id === doc\.id/);
  assert.match(route, /finalAmountPaisa/);
  assert.match(route, /fulfillCapturedPayment/);
  assert.doesNotMatch(route, /export async function GET/);
});

test("checkout applies legacy coupon, referral and credit rules with atomic reservations", async () => {
  const route = await source("apps/web/src/app/api/payments/order/route.ts");
  assert.match(route, /couponDiscount/);
  assert.match(route, /couponCodeInput/);
  assert.doesNotMatch(route, /body\.couponId/);
  assert.match(route, /Coupon IDs are server-resolved only/);
  assert.match(route, /coupon.active !== true/);
  assert.match(route, /couponId && referralCodeInput/);
  assert.match(route, /You cannot use your own referral code/);
  assert.match(route, /Referral code is invalid/);
  assert.match(route, /enforceOrderRateLimit/);
  assert.match(route, /purchaseCoversRequestedMedium/);
  assert.match(route, /const medium = clean\(body\.medium, 30\) \|\| "Hindi"/);
  assert.match(route, /coupon\.oneUsePerUser === true/);
  assert.match(route, /usedCount \+ reservedCount >= maxUses/);
  assert.match(route, /couponReservations/);
  assert.match(route, /couponUserReservations/);
  assert.match(route, /referralCode/);
  assert.match(route, /referralDiscount = Math\.min\(10/);
  assert.match(route, /referralCreditsReserved/);
  assert.match(route, /paymentCreditReservations/);
  assert.match(route, /if \(referralCodeInput\)/);
  assert.match(route, /referralDiscount < 1/);
  assert.match(route, /creditsUsed/);
  assert.match(route, /Math\.floor\(Math\.max\(0, finalAmount - 1\)\)/);
  assert.match(route, /Math\.round\(finalAmount \* 100\) \/ 100/);
  assert.match(route, /Math\.round\(finalAmount \* 100\)/);
  const checkoutUi = await source("apps/web/src/app/packages/package-purchase-button.tsx");
  assert.match(checkoutUi, /Coupon code/);
  assert.match(checkoutUi, /Referral code/);
  assert.match(checkoutUi, /Use referral credits/);
  assert.match(checkoutUi, /couponCode:/);
  assert.match(checkoutUi, /referralCode:/);
  assert.ok(checkoutUi.indexOf("await loadCheckout()") < checkoutUi.indexOf('fetch("/api/payments/order"'));
  const libraryCheckoutUi = await source("apps/web/src/app/library/purchase-button.tsx");
  assert.ok(libraryCheckoutUi.indexOf("await loadCheckout()") < libraryCheckoutUi.indexOf('fetch("/api/payments/order"'));
});

test("payment fulfillment atomically applies coupon usage, referral reward, credit debit and notifications", async () => {
  const fulfill = await source("apps/web/src/modules/payments/fulfill.ts");
  assert.match(fulfill, /paymentEffects/);
  assert.match(fulfill, /referralTransactions/);
  assert.match(fulfill, /referrerReward: 15/);
  assert.match(fulfill, /referralCredits: FieldValue\.increment\(15\)/);
  assert.match(fulfill, /usedCount: FieldValue\.increment\(1\)/);
  assert.match(fulfill, /usedBy: FieldValue\.arrayUnion/);
  assert.match(fulfill, /referralCreditsReserved/);
  assert.match(fulfill, /creditsApplied/);
  assert.match(fulfill, /Reserved referral credits are missing/);
  assert.match(fulfill, /reservedForOrder !== creditsRequested/);
  assert.match(fulfill, /reservedTotal < reservedForOrder/);
  assert.match(fulfill, /notifications/);
  assert.match(fulfill, /transaction\.create\(effectRef/);
  const contentRoute = await source("apps/web/src/app/api/library/content/route.ts");
  assert.match(contentRoute, /purchaseCoversBookMedium/);
});

test("admin payment ledger is read-only, server-authorized and does not expose provider secrets", async () => {
  const route = await source("apps/web/src/app/api/admin/payments/route.ts");
  const page = await source("apps/web/src/app/admin/payments/page.tsx");
  const consolePage = await source("apps/web/src/app/admin/admin-console.tsx");
  assert.match(route, /requireAdmin/);
  assert.match(route, /orderBy\("createdAt", "desc"\)/);
  assert.match(route, /limit\(100\)/);
  assert.match(route, /couponReservations/);
  assert.match(route, /paymentCreditReservations/);
  assert.match(route, /Cache-Control.*no-store/);
  assert.doesNotMatch(route, /RAZORPAY_KEY_SECRET|FIREBASE_SERVICE_ACCOUNT/);
  assert.doesNotMatch(route, /export async function POST|refunds\.create|transaction\.update/);
  assert.match(page, /read-only view/i);
  assert.match(page, /Outstanding checkout reservations/);
  assert.match(page, /not released automatically/);
  assert.match(consolePage, /href="\/admin\/payments"/);
});


test("refund requests are account-bound, paid-order-only and manual-review-only", async () => {
  const student = await source("apps/web/src/app/api/payments/refund-requests/route.ts");
  const admin = await source("apps/web/src/app/api/admin/refund-requests/route.ts");
  const studentPage = await source("apps/web/src/app/account/refunds/page.tsx");
  const adminPage = await source("apps/web/src/app/admin/refunds/page.tsx");
  const dashboard = await source("apps/web/src/app/dashboard/dashboard-home.tsx");
  assert.match(student, /verifyRequestIdToken/);
  assert.match(student, /order.userId !== token.uid/);
  assert.match(student, /order.status !== "paid"/);
  assert.match(student, /Boolean\(doc.data\(\).razorpayPaymentId\)/);
  assert.match(student, /transaction.create\(requestRef/);
  assert.match(student, /transaction.create\(eventRef/);
  assert.match(student, /actorRole: "student"/);
  assert.match(admin, /requireAdmin/);
  assert.match(admin, /approved_for_manual_processing/);
  assert.match(admin, /manual_refund_recorded/);
  assert.match(admin, /refundRequestEvents/);
  assert.match(admin, /actorRole: "admin"/);
  assert.match(admin, /actorUid/);
  assert.match(admin, /transaction\.create\(eventRef/);
  assert.match(admin, /razorpayRefundId/);
  assert.match(admin, /manualRefundAmount/);
  assert.match(admin, /DUPLICATE_REFUND_REFERENCE/);
  assert.match(admin, /INVALID_REFUND_AMOUNT/);
  assert.doesNotMatch(admin, /razorpay\.refunds|refunds\.create|purchases.*update/);
  assert.match(studentPage, /does not guarantee approval/);
  assert.match(adminPage, /No Razorpay refund is initiated/);
  assert.match(adminPage, /Review history/);
  assert.match(adminPage, /Razorpay refund ID/);
  assert.match(studentPage, /Refund recorded/);
  assert.match(dashboard, /href="\/account\/refunds"/);
});


test("profile bootstrap assigns referral codes server-side and exposes own balance only", async () => {
  const bootstrap = await source("apps/web/src/app/api/profile/bootstrap/route.ts");
  const me = await source("apps/web/src/app/api/me/route.ts");
  const admin = await source("apps/web/src/lib/auth/require-admin.ts");
  assert.match(bootstrap, /verifyRequestIdToken/);
  assert.match(bootstrap, /randomBytes/);
  assert.match(bootstrap, /LEGACY_COLLECTIONS\.referralCodes/);
  assert.match(bootstrap, /transaction\.create\(codeRef/);
  assert.match(bootstrap, /where\("referralCode", "==", code\)/);
  assert.doesNotMatch(bootstrap, /body\.referralCode/);
  assert.match(me, /referralCode:/);
  assert.match(me, /referralCredits:/);
  assert.match(me, /hasAdminAccess\(token\)/);
  assert.match(admin, /export function hasAdminAccess/);
});


test("failed Razorpay payment attempts are recorded without releasing retryable reservations", async () => {
  const webhook = await source("apps/web/src/app/api/payments/webhook/route.ts");
  const recorder = await source("apps/web/src/modules/payments/record-failed-attempt.ts");
  assert.match(webhook, /event\.event === "payment\.failed"/);
  assert.match(webhook, /client\.payments\.fetch/);
  assert.match(webhook, /confirmedPayment\.status !== "failed"/);
  assert.match(webhook, /payment_state_advanced/);
  assert.match(webhook, /recordFailedPaymentAttempt/);
  assert.doesNotMatch(webhook, /orders\.fetchPayments|releaseFailedPaymentReservations/);
  assert.match(recorder, /paymentFailureEvents/);
  assert.match(recorder, /runTransaction/);
  assert.match(recorder, /reservationsRetained: true/);
  assert.match(recorder, /lastFailedPaymentId/);
  assert.doesNotMatch(recorder, /couponReservations|paymentCreditReservations|transaction\.delete|reservedCount/);
  const ledger = await source("apps/web/src/app/admin/payments/page.tsx");
  assert.match(ledger, /Reservations retained while the order may be retried/);
});


test("coupon administration is admin-only and never edits usage accounting", async () => {
  const route = await source("apps/web/src/app/api/admin/coupons/route.ts");
  const page = await source("apps/web/src/app/admin/coupons/page.tsx");
  const consolePage = await source("apps/web/src/app/admin/admin-console.tsx");
  assert.match(route, /requireAdmin/);
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function POST/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /transaction\.create\(ref/);
  assert.match(route, /transaction\.update\(ref/);
  assert.match(route, /usedCount \+ reservedCount/);
  assert.match(route, /oneUsePerUser !==/);
  assert.match(route, /couponUserReservations/);
  assert.match(route, /policy cannot change while checkout reservations are outstanding/);
  assert.doesNotMatch(route, /usedCount:\s*0.*PATCH|reservedCount:\s*0.*PATCH|export async function DELETE/);
  assert.match(page, /Deactivate/);
  assert.match(page, /reservedCount/);
  assert.match(consolePage, /href="\/admin\/coupons"/);
});


test("result discovery remains bound to approved legacy-synced university forms", async () => {
  const options = await source("apps/web/src/modules/result-alerts/options.ts");
  const monitor = await source("apps/web/src/app/api/admin/result-alerts/monitor/route.ts");
  assert.match(options, /result_form_options/);
  assert.match(options, /active_nep_form/);
  assert.match(options, /safeFormKey/);
  assert.match(options, /legacy-live-options/);
  assert.match(monitor, /requireAdmin/);
  assert.match(monitor, /getResultOptions/);
  assert.match(monitor, /approvedSources/);
  assert.match(monitor, /automaticCheckingPaused/);
});

test("result discovery does not send WhatsApp inline; all result notifications use the consent-aware retry worker", async () => {
  const processRoute = await source("apps/web/src/app/api/result-alerts/process/route.ts");
  const retryRoute = await source("apps/web/src/app/api/result-alerts/notifications/process/route.ts");
  assert.doesNotMatch(processRoute, /sendStudentResultWhatsApp|sendStudentResultTelegram/);
  assert.match(processRoute, /registration\.consentWhatsAppResult === true/);
  assert.match(processRoute, /registration\.consentTelegramGroup === true/);
  assert.match(processRoute, /studentTelegramStatus: telegramStatus/);
  assert.match(retryRoute, /sendStudentResultWhatsApp/);
  assert.match(retryRoute, /sendStudentResultTelegram/);
  assert.match(retryRoute, /attempts: prefix \+ "Attempts"/);
  assert.match(retryRoute, /lease: prefix \+ "LeaseUntil"/);
  assert.match(retryRoute, /dead_letter/);
});

test("student consent changes requeue only unsent result notifications and are rechecked before delivery", async () => {
  const register = await source("apps/web/src/app/api/result-alerts/register/route.ts");
  const form = await source("apps/web/src/app/results/result-alert-form.tsx");
  const delivery = await source("apps/web/src/app/api/result-alerts/notifications/process/route.ts");
  assert.match(register, /consentWhatsAppResult && !mobile/);
  assert.doesNotMatch(register, /if \(!consentWhatsAppResult\)/);
  assert.match(register, /if \(consentWhatsAppResult && !mobile\)/);
  assert.doesNotMatch(form, /consentWhatsAppResult[^\\n]*required/);
  assert.match(register, /transaction\.get\(outputRef\)/);
  assert.match(register, /studentWhatsAppStatus = "pending"/);
  assert.match(register, /studentTelegramStatus = "pending"/);
  assert.match(register, /studentWhatsAppSent !== true/);
  assert.match(register, /studentTelegramSent !== true/);
  assert.match(delivery, /transaction\.get\(registrationRef\)/);
  assert.match(delivery, /registration\.consentWhatsAppResult === true/);
  assert.match(delivery, /registration\.consentTelegramGroup === true/);
});

test("Telegram group notices require explicit consent and never include student identifiers or marks", async () => {
  const sender = await source("apps/web/src/modules/notifications/telegram.ts");
  const register = await source("apps/web/src/app/api/result-alerts/register/route.ts");
  const form = await source("apps/web/src/app/results/result-alert-form.tsx");
  assert.match(register, /consentTelegramGroup/);
  assert.match(form, /No name, roll number, phone number or marks will be shared/);
  assert.match(sender, /TELEGRAM_BOT_TOKEN/);
  assert.match(sender, /TELEGRAM_PUBLIC_CHAT_ID/);
  assert.match(sender, /approved official result portal/);
  assert.match(sender, /does not contain any student's personal details/);
  assert.doesNotMatch(sender, /rollNo|studentName|mobile|marksSummary/);
});

test("result-alert admin monitoring is authenticated and provides pause and manual retry controls", async () => {
  const route = await source("apps/web/src/app/api/admin/result-alerts/monitor/route.ts");
  const page = await source("apps/web/src/app/admin/result-alerts/page.tsx");
  const consolePage = await source("apps/web/src/app/admin/admin-console.tsx");
  assert.match(route, /requireAdmin/);
  assert.match(route, /automaticCheckingPaused/);
  assert.match(route, /retry_queue/);
  assert.match(route, /retry_notification/);
  assert.match(route, /deadLetters/);
  assert.match(page, /Dead-letter notifications/);
  assert.match(page, /Pause checks/);
  assert.match(page, /Resume checks/);
  assert.match(consolePage, /href="\/admin\/result-alerts"/);
});

test("result-alert schedules are secret-header-only and skip until deployment configuration exists", async () => {
  const workflow = await source(".github/workflows/result-alert-processing.yml");
  assert.match(workflow, /schedule:/);
  assert.match(workflow, /PDUSU_APP_URL/);
  assert.match(workflow, /secrets\.RESULT_CRON_SECRET/);
  assert.match(workflow, /x-cron-secret:/);
  assert.match(workflow, /api\/result-alerts\/process/);
  assert.match(workflow, /api\/result-alerts\/notifications\/process/);
  assert.match(workflow, /No request was sent/);
  assert.doesNotMatch(workflow, /RESULT_CRON_SECRET.*https?:\/\//);
});

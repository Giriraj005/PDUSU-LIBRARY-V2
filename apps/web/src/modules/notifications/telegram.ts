import "server-only";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character] || character);
}

/**
 * Sends a deliberately non-identifying notice to the configured university
 * Telegram group. Never include a student's name, roll number, phone or marks.
 */
export async function sendStudentResultTelegram(input: {
  yearPart: string;
  officialUrl: string;
}) {
  const token = process.env.TELEGRAM_BOT_TOKEN || "";
  const chatId = process.env.TELEGRAM_PUBLIC_CHAT_ID || "";
  if (!token || !chatId) throw new Error("Telegram result group is not configured.");

  const yearPart = escapeHtml(input.yearPart.slice(0, 140));
  const url = new URL(input.officialUrl);
  const allowedPaths = new Set([
    "/nep_result.aspx", "/pg_nep_result.aspx", "/ugresult.aspx",
    "/pg_result.aspx", "/ugbedresult.aspx", "/masemesterresult_credit.aspx"
  ]);
  if (url.protocol !== "https:" || url.hostname !== "result26.shekhauniexam.in" ||
      url.port || url.username || url.password || url.search || url.hash ||
      !allowedPaths.has(url.pathname.toLowerCase())) {
    throw new Error("Telegram result link is not an approved official result portal.");
  }

  const text = [
    "<b>Shekhawati University result update</b>",
    "",
    "A result has been detected for: <b>" + yearPart + "</b>",
    "",
    '<a href="' + escapeHtml(url.toString()) + '">Open official result portal</a>',
    "",
    "This group notice does not contain any student's personal details."
  ].join("\n");

  const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15000)
  });
  const result = await response.json().catch(() => ({})) as {
    ok?: boolean;
    description?: string;
    result?: { message_id?: number };
  };
  if (!response.ok || result.ok !== true) {
    throw new Error(String(result.description || "Telegram message delivery failed.").slice(0, 400));
  }
  return { success: true, messageId: result.result?.message_id ?? null };
}

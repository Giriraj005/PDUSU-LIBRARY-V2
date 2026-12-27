class WhatsAppDeliveryError extends Error {
  constructor(message: string, public code: number | null, public httpStatus: number) {
    super(message);
  }
}

function normalizeWhatsAppNumber(value: unknown): string {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10) return "91" + digits;
  return digits.length >= 11 && digits.length <= 13 ? digits : "";
}

function getConfig() {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !token) throw new Error("WhatsApp Cloud API is not configured.");
  return { phoneNumberId, token };
}

async function sendMessage(payload: Record<string, unknown>) {
  const { phoneNumberId, token } = getConfig();
  const response = await fetch("https://graph.facebook.com/v20.0/" + phoneNumberId + "/messages", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({})) as {
    error?: { message?: string; code?: number };
    messages?: Array<{ id?: string }>;
  };
  if (!response.ok) {
    throw new WhatsAppDeliveryError(
      data.error?.message || "WhatsApp message delivery failed.",
      typeof data.error?.code === "number" ? data.error.code : null,
      response.status
    );
  }
  return data;
}

export async function sendStudentResultWhatsApp(input: {
  to: string;
  rollNo: string;
  yearPart: string;
  summary: string;
  officialUrl: string;
}) {
  const to = normalizeWhatsAppNumber(input.to);
  if (!to) throw new Error("The registered WhatsApp number is invalid.");

  const text = [
    "PDUSU result update",
    "",
    "Roll number: " + input.rollNo,
    "Course: " + input.yearPart,
    "",
    input.summary.slice(0, 1200) || "Your result has been detected.",
    "",
    "Official result portal: " + input.officialUrl
  ].join("\n");

  try {
    const freeform = await sendMessage({
      to,
      type: "text",
      text: { preview_url: true, body: text.slice(0, 3900) }
    });
    return { success: true, method: "freeform", messageId: freeform.messages?.[0]?.id || null };
  } catch (freeformError) {
    // Only fall back when Meta explicitly rejects free-form messaging because
    // the customer-service window has closed. Network/timeout/unknown errors
    // are ambiguous: retrying via a template could send a duplicate message.
    if (!(freeformError instanceof WhatsAppDeliveryError) || freeformError.code !== 131047) {
      throw freeformError;
    }
    const templateName = process.env.WHATSAPP_STUDENT_RESULT_TEMPLATE_NAME || "pdusu_result_status_v1";
    const languageCode = process.env.WHATSAPP_STUDENT_RESULT_TEMPLATE_LANG || "en_US";
    try {
      const template = await sendMessage({
        to,
        type: "template",
        template: {
          name: templateName,
          language: { code: languageCode },
          components: [{
            type: "body",
            parameters: [input.rollNo, input.yearPart, input.summary.slice(0, 700) || "Result found", input.officialUrl]
              .map((value) => ({ type: "text", text: String(value).slice(0, 950) }))
          }]
        }
      });
      return { success: true, method: "template", messageId: template.messages?.[0]?.id || null };
    } catch (templateError) {
      const first = freeformError instanceof Error ? freeformError.message : "Free-form message failed.";
      const second = templateError instanceof Error ? templateError.message : "Template message failed.";
      throw new Error(first + " | " + second);
    }
  }
}

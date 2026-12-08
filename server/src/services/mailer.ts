import { AppError } from "../utils/AppError.js";
import nodemailer from "nodemailer";
import logger from "../config/logger.js";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const TAG = "[Mailer]";

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

/**
 * Low-level email send via Brevo. Returns true on success.
 * If BREVO_API_KEY is missing, logs a warning and no-ops (other channels unaffected).
 */
export async function sendEmail(params: SendEmailParams): Promise<boolean> {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return sendEmailViaSmtp(params);
  }

  return sendEmailViaBrevo(params);
}

async function sendEmailViaSmtp(params: SendEmailParams): Promise<boolean> {
  const from = process.env.EMAIL_FROM ?? process.env.SMTP_USER;
  const fromName = process.env.EMAIL_FROM_NAME ?? "SearchCraft";
  const port = Number(process.env.SMTP_PORT ?? 465);
  const secure = (process.env.SMTP_SECURE ?? String(port === 465)).toLowerCase() === "true";

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: `"${fromName}" <${from}>`,
      to: params.to,
      subject: params.subject,
      text: params.text ?? stripHtml(params.html),
      html: params.html,
    });

    logger.info(`${TAG} Sent via SMTP to ${params.to}: ${params.subject}`);
    return true;
  } catch (err) {
    logger.error(`${TAG} SMTP send failed to ${params.to}: ${(err as Error).message}`);
    return false;
  }
}

async function sendEmailViaBrevo(params: SendEmailParams): Promise<boolean> {
  const apiKey = process.env.BREVO_API_KEY;
  const from = process.env.EMAIL_FROM ?? "support@demo-panel.local";
  const fromName = process.env.EMAIL_FROM_NAME ?? "SearchCraft";

  if (!apiKey) {
    logger.warn(`${TAG} BREVO_API_KEY not configured — skipping email to ${params.to}`);
    return false;
  }

  try {
    const res = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: fromName, email: from },
        to: [{ email: params.to }],
        subject: params.subject,
        textContent: params.text ?? stripHtml(params.html),
        htmlContent: params.html,
      }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      logger.error(`${TAG} Failed to send to ${params.to}`, body);
      return false;
    }

    logger.info(`${TAG} Sent to ${params.to}: ${params.subject}`);
    return true;
  } catch (err) {
    logger.error(`${TAG} Error sending to ${params.to}: ${(err as Error).message}`);
    return false;
  }
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

/** Legacy helper used by existing auth flow — kept for back-compat, now routes through notify(). */
export async function sendOtpEmail(email: string, code: string): Promise<void> {
  if (!process.env.BREVO_API_KEY && !(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)) {
    throw new AppError(503, "Email delivery is not configured. Sign in with your password or contact your administrator.");
  }
  const { notify } = await import("./notificationService.js");
  await notify({
    userId: null,
    overrideEmail: email,
    event: "auth.otp",
    data: { code },
  });
}

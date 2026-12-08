import { sendEmail } from "./mailer.js";
import logger from "../config/logger.js";
import type { IReferral } from "../models/Referral.js";

const TAG = "[ReferralEmail]";

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const BRAND_PRIMARY = "#546B41";
const BRAND_ACCENT = "#99AD7A";
const PAGE_BG = "#F4F5F7";
const SURFACE = "#FFFFFF";
const TEXT_PRIMARY = "#0F172A";
const TEXT_SECONDARY = "#475569";
const TEXT_MUTED = "#94A3B8";
const BORDER = "#E2E8F0";

interface SendReferralApprovalOptions {
  referral: IReferral;
  tempPassword: string;
  isNewAccount?: boolean;
}

export async function sendReferralApprovalEmail({
  referral,
  tempPassword,
  isNewAccount = true,
}: SendReferralApprovalOptions): Promise<boolean> {
  const clientUrl = process.env.CLIENT_URL ?? "http://localhost:5173";
  const emailLogoUrl = process.env.EMAIL_LOGO_URL ?? `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/assets/email-logo.png`;
  const supportEmail = process.env.SUPPORT_EMAIL ?? "support@demo-panel.local";
  const loginUrl = `${clientUrl}/login?email=${encodeURIComponent(referral.email)}&pwd=${encodeURIComponent(tempPassword)}`;

  const credentialRows = `
    <tr>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px; border-bottom: 1px solid ${BORDER};">Login Email</td>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 14px; color: ${TEXT_PRIMARY}; font-weight: 700; border-bottom: 1px solid ${BORDER}; font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;">${referral.email}</td>
    </tr>
    <tr>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px; border-bottom: 1px solid ${BORDER};">Password</td>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 14px; color: ${TEXT_PRIMARY}; font-weight: 700; border-bottom: 1px solid ${BORDER}; font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;">${tempPassword}</td>
    </tr>
    <tr>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px; border-bottom: 1px solid ${BORDER};">Referral Code</td>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 15px; color: ${BRAND_PRIMARY}; font-weight: 800; border-bottom: 1px solid ${BORDER}; letter-spacing: 0.5px;">${referral.referredByCode || "—"}</td>
    </tr>
    <tr>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px; border-bottom: 1px solid ${BORDER};">Referred By</td>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 14px; color: ${TEXT_PRIMARY}; font-weight: 600; border-bottom: 1px solid ${BORDER};">${referral.referredByName || "—"}</td>
    </tr>
    <tr>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px; border-bottom: 1px solid ${BORDER};">Commission Rate</td>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 14px; color: #059669; font-weight: 700; border-bottom: 1px solid ${BORDER};">${referral.commissionRate}% per fulfilled shipment</td>
    </tr>
    <tr>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px;">Account Access</td>
      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_SECONDARY}; font-weight: 600;">
        <span style="background: #ECFDF5; color: #047857; padding: 3px 8px; border-radius: 4px; font-size: 12px;">Partner Dashboard (Read-Only)</span>
      </td>
    </tr>
  `;

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <title>Welcome to SearchCraft Partner Network</title>
    <style>
      @media only screen and (max-width: 620px) {
        .email-shell { padding: 12px 8px !important; }
        .email-card { border-radius: 12px !important; }
        .email-content { padding: 20px 18px !important; }
        .email-logo { width: 64px !important; height: auto !important; }
        .cta-btn { display: block !important; width: 100% !important; text-align: center !important; padding: 14px 20px !important; box-sizing: border-box !important; }
        .info-col { width: 100% !important; display: block !important; }
      }
    </style>
  </head>
  <body style="margin: 0; padding: 0; background-color: ${PAGE_BG}; -webkit-font-smoothing: antialiased; font-family: ${FONT};">
    <div style="display: none; max-height: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: ${PAGE_BG};">
      Your SearchCraft Affiliate Partner application has been approved! Log in to view your dashboard.
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-shell" style="background-color: ${PAGE_BG}; padding: 32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="email-card"
                 style="max-width: 600px; width: 100%; background-color: ${SURFACE}; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08); border: 1px solid ${BORDER};">

            <!-- Top SearchCraft Brand Gradient -->
            <tr>
              <td style="height: 6px; line-height: 0; font-size: 0; background: linear-gradient(90deg, #546B41 0%, #99AD7A 50%, #DCCCAC 100%);">&nbsp;</td>
            </tr>

            <!-- Header with Official SearchCraft Logo -->
            <tr>
              <td style="padding: 28px 36px 18px; border-bottom: 1px solid #F1F5F9; background-color: #FFFFFF;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="left" valign="middle">
                      <a href="${clientUrl}" target="_blank" rel="noopener" style="text-decoration: none; display: inline-block;">
                        <img class="email-logo" src="${emailLogoUrl}" width="72" height="72" alt="SearchCraft Logistics"
                             style="display: block; width: 72px; max-width: 100%; height: auto; border: 0; outline: none; text-decoration: none; font-weight: bold; font-size: 20px; color: ${BRAND_PRIMARY};" />
                      </a>
                    </td>
                    <td align="right" valign="middle">
                      <span style="display: inline-block; padding: 4px 10px; border-radius: 14px; background: #FFF8EC; border: 1px solid #DCCCAC; color: ${BRAND_PRIMARY}; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                        Partner Network
                      </span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Main Body Content -->
            <tr>
              <td class="email-content" style="padding: 32px 36px 36px; color: ${TEXT_PRIMARY}; font-family: ${FONT};">

                <!-- Status Tag -->
                <div style="display: inline-block; padding: 5px 12px; border-radius: 16px; background-color: #ECFDF5; border: 1px solid #A7F3D0; color: #047857; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 16px;">
                  ✓ Application Approved
                </div>

                <h1 style="margin: 0 0 14px; font-family: ${FONT}; font-size: 22px; font-weight: 800; color: ${TEXT_PRIMARY}; line-height: 1.35;">
                  Welcome to SearchCraft Partner Network!
                </h1>

                <p style="margin: 0 0 18px; font-size: 14px; color: ${TEXT_SECONDARY}; line-height: 1.65;">
                  Dear <strong>${referral.name}</strong>,<br />
                  We are pleased to inform you that your application for the <strong>SearchCraft Affiliate & Referral Program</strong> has been officially approved! You now have direct access to your dedicated partner dashboard to track referred merchants, track completed orders, and review commissions.
                </p>

                <!-- Credentials Card -->
                <div style="margin: 24px 0; background-color: #F8FAFC; border: 1px solid ${BORDER}; border-radius: 12px; overflow: hidden;">
                  <div style="padding: 10px 16px; background-color: #F1F5F9; border-bottom: 1px solid ${BORDER}; font-size: 12px; font-weight: 700; color: ${TEXT_PRIMARY}; text-transform: uppercase; letter-spacing: 0.6px;">
                    🔑 Your Login & Partner Credentials
                  </div>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                    ${credentialRows}
                  </table>
                </div>

                <div style="margin: 0 0 24px; font-size: 12px; color: #92400E; background-color: #FFFBEB; border: 1px solid #FDE68A; padding: 10px 14px; border-radius: 8px; line-height: 1.55;">
                  <strong>⚡ Quick Sign In:</strong> Click the button below — your email and password will be filled in automatically. After logging in, you will be asked to enter the <strong>Referral Code</strong> shown above (<strong>${referral.referredByCode || ""}</strong>) once to verify your account. Save the password above for future logins at <a href="${clientUrl}/login" style="color: ${BRAND_PRIMARY};">${clientUrl}/login</a>.
                </div>

                <!-- Direct CTA Button -->
                <div style="margin: 28px 0 20px; text-align: center;">
                  <a href="${loginUrl}" target="_blank" rel="noopener" class="cta-btn"
                     style="display: inline-block; padding: 14px 38px; background-color: ${BRAND_PRIMARY}; font-family: ${FONT}; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 10px; letter-spacing: 0.3px; box-shadow: 0 3px 8px rgba(84, 107, 65, 0.35);">
                    Direct Sign In to Dashboard →
                  </a>
                </div>

                <p style="margin: 0 0 24px; font-size: 12px; color: ${TEXT_MUTED}; text-align: center; word-break: break-all;">
                  Having trouble with the button? Copy and paste this link in your browser:<br />
                  <a href="${loginUrl}" style="color: ${BRAND_PRIMARY}; text-decoration: underline;">${loginUrl}</a>
                </p>

                <!-- Quick Start Guide -->
                <div style="border-top: 1px solid ${BORDER}; padding-top: 22px; margin-top: 22px;">
                  <h3 style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: ${TEXT_PRIMARY};">
                    How it works:
                  </h3>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                    <tr>
                      <td style="padding: 6px 0; font-size: 13px; color: ${TEXT_SECONDARY}; line-height: 1.6;">
                        <strong>1. Share &amp; refer:</strong> Introduce ecommerce sellers, brands, and businesses to SearchCraft and help them get started with discounted shipping rates.
                      </td>
                    </tr>
                    <tr>
                      <td style="padding: 6px 0; font-size: 13px; color: ${TEXT_SECONDARY}; line-height: 1.6;">
                        <strong>2. Merchants Register:</strong> Sellers apply your code during sign-up to unlock exclusive shipping rates.
                      </td>
                    </tr>
                    <tr>
                      <td style="padding: 6px 0; font-size: 13px; color: ${TEXT_SECONDARY}; line-height: 1.6;">
                        <strong>3. Earn Commission:</strong> You receive <strong style="color: #059669;">${referral.commissionRate}% commission</strong> automatically on every delivered shipment fulfilled by your referred merchants.
                      </td>
                    </tr>
                    <tr>
                      <td style="padding: 6px 0; font-size: 13px; color: ${TEXT_SECONDARY}; line-height: 1.6;">
                        <strong>4. Monthly Payouts:</strong> Accrued commissions are directly remitted to your verified bank account.
                      </td>
                    </tr>
                  </table>
                </div>

              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td style="padding: 24px 36px; background-color: #FAFAFC; border-top: 1px solid ${BORDER}; font-family: ${FONT}; font-size: 12px; color: ${TEXT_MUTED}; line-height: 1.6;">
                <p style="margin: 0 0 6px;">
                  Need help? Contact our partner support desk at
                  <a href="mailto:${supportEmail}" style="color: ${BRAND_PRIMARY}; text-decoration: none; font-weight: 600;">${supportEmail}</a>.
                </p>
                <p style="margin: 0; color: #94A3B8;">
                  © ${new Date().getFullYear()} SearchCraft Logistics. All rights reserved.
                </p>
              </td>
            </tr>

          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  try {
    const success = await sendEmail({
      to: referral.email,
      subject: `🎉 Congratulations! Your SearchCraft Affiliate Partner Application is Approved`,
      html,
    });
    if (success) {
      logger.info(`${TAG} Welcome & credentials email sent to ${referral.email}`);
    }
    return success;
  } catch (err: any) {
    logger.error(`${TAG} Failed to send approval email to ${referral.email}: ${err.message}`);
    return false;
  }
}

export async function sendReferralSubmissionEmail({
  referral,
  tempPassword,
}: {
  referral: IReferral;
  tempPassword: string;
}): Promise<boolean> {
  const clientUrl = process.env.CLIENT_URL ?? "http://localhost:5173";
  const emailLogoUrl = process.env.EMAIL_LOGO_URL ?? `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/assets/email-logo.png`;
  const supportEmail = process.env.SUPPORT_EMAIL ?? "support@demo-panel.local";
  const loginUrl = `${clientUrl}/login?email=${encodeURIComponent(referral.email)}&pwd=${encodeURIComponent(tempPassword)}`;

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <title>SearchCraft Affiliate Application Received</title>
    <style>
      @media only screen and (max-width: 620px) {
        .email-shell { padding: 12px 8px !important; }
        .email-card { border-radius: 12px !important; }
        .email-content { padding: 20px 18px !important; }
        .email-logo { width: 64px !important; height: auto !important; }
        .cta-btn { display: block !important; width: 100% !important; text-align: center !important; padding: 14px 20px !important; box-sizing: border-box !important; }
      }
    </style>
  </head>
  <body style="margin: 0; padding: 0; background-color: ${PAGE_BG}; -webkit-font-smoothing: antialiased; font-family: ${FONT};">
    <div style="display: none; max-height: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: ${PAGE_BG};">
      Your SearchCraft Affiliate Partner application has been received. Log in to track your application status.
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-shell" style="background-color: ${PAGE_BG}; padding: 32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="email-card"
                 style="max-width: 600px; width: 100%; background-color: ${SURFACE}; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08); border: 1px solid ${BORDER};">

            <tr>
              <td style="height: 6px; line-height: 0; font-size: 0; background: linear-gradient(90deg, #546B41 0%, #99AD7A 50%, #DCCCAC 100%);">&nbsp;</td>
            </tr>

            <tr>
              <td style="padding: 28px 36px 18px; border-bottom: 1px solid #F1F5F9; background-color: #FFFFFF;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="left" valign="middle">
                      <a href="${clientUrl}" target="_blank" rel="noopener" style="text-decoration: none; display: inline-block;">
                        <img class="email-logo" src="${emailLogoUrl}" width="72" height="72" alt="SearchCraft Logistics"
                             style="display: block; width: 72px; max-width: 100%; height: auto; border: 0;" />
                      </a>
                    </td>
                    <td align="right" valign="middle">
                      <span style="display: inline-block; padding: 4px 10px; border-radius: 14px; background: #FFF8EC; border: 1px solid #DCCCAC; color: ${BRAND_PRIMARY}; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                        Partner Network
                      </span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="email-content" style="padding: 32px 36px 36px; color: ${TEXT_PRIMARY}; font-family: ${FONT};">

                <div style="display: inline-block; padding: 5px 12px; border-radius: 16px; background-color: #EFF6FF; border: 1px solid #BFDBFE; color: #1D4ED8; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 16px;">
                  ✓ Application Received
                </div>

                <h1 style="margin: 0 0 14px; font-family: ${FONT}; font-size: 22px; font-weight: 800; color: ${TEXT_PRIMARY}; line-height: 1.35;">
                  Welcome to the SearchCraft Partner Program!
                </h1>

                <p style="margin: 0 0 18px; font-size: 14px; color: ${TEXT_SECONDARY}; line-height: 1.65;">
                  Dear <strong>${referral.name}</strong>,<br />
                  Thank you for applying to the <strong>SearchCraft Affiliate &amp; Referral Program</strong>. Your application and KYC documents are now under review. Our team will verify them within <strong>24–48 business hours</strong>.
                </p>

                <div style="margin: 24px 0; background-color: #F8FAFC; border: 1px solid ${BORDER}; border-radius: 12px; overflow: hidden;">
                  <div style="padding: 10px 16px; background-color: #F1F5F9; border-bottom: 1px solid ${BORDER}; font-size: 12px; font-weight: 700; color: ${TEXT_PRIMARY}; text-transform: uppercase; letter-spacing: 0.6px;">
                    🔑 Your Login Credentials
                  </div>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                    <tr>
                      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px; border-bottom: 1px solid ${BORDER};">Login Email</td>
                      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 14px; color: ${TEXT_PRIMARY}; font-weight: 700; border-bottom: 1px solid ${BORDER}; font-family: 'SFMono-Regular', Consolas, monospace;">${referral.email}</td>
                    </tr>
                    <tr>
                      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px; border-bottom: 1px solid ${BORDER};">Password</td>
                      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 14px; color: ${TEXT_PRIMARY}; font-weight: 700; border-bottom: 1px solid ${BORDER}; font-family: 'SFMono-Regular', Consolas, monospace;">${tempPassword}</td>
                    </tr>
                    <tr>
                      <td style="padding: 12px 16px; font-family: ${FONT}; font-size: 13px; color: ${TEXT_MUTED}; width: 140px;">Application Status</td>
                      <td style="padding: 12px 16px;">
                        <span style="background: #FFF7ED; color: #C2410C; padding: 3px 8px; border-radius: 4px; font-size: 12px; font-weight: 700;">Pending KYC Review</span>
                      </td>
                    </tr>
                  </table>
                </div>

                <div style="margin: 0 0 24px; font-size: 12px; color: #92400E; background-color: #FFFBEB; border: 1px solid #FDE68A; padding: 10px 14px; border-radius: 8px; line-height: 1.55;">
                  <strong>⚡ Track your application:</strong> Click the button below to log in — your email and password will be filled in automatically. Save the password above for future logins at <a href="${clientUrl}/login" style="color: ${BRAND_PRIMARY};">${clientUrl}/login</a>.
                </div>

                <div style="margin: 28px 0 20px; text-align: center;">
                  <a href="${loginUrl}" target="_blank" rel="noopener" class="cta-btn"
                     style="display: inline-block; padding: 14px 38px; background-color: ${BRAND_PRIMARY}; font-family: ${FONT}; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 10px; letter-spacing: 0.3px; box-shadow: 0 3px 8px rgba(84, 107, 65, 0.35);">
                    Login to Track Application →
                  </a>
                </div>

                <p style="margin: 0 0 24px; font-size: 12px; color: ${TEXT_MUTED}; text-align: center; word-break: break-all;">
                  Having trouble? Copy and paste this link in your browser:<br />
                  <a href="${loginUrl}" style="color: ${BRAND_PRIMARY}; text-decoration: underline;">${loginUrl}</a>
                </p>

              </td>
            </tr>

            <tr>
              <td style="padding: 24px 36px; background-color: #FAFAFC; border-top: 1px solid ${BORDER}; font-family: ${FONT}; font-size: 12px; color: ${TEXT_MUTED}; line-height: 1.6;">
                <p style="margin: 0 0 6px;">
                  Questions? Contact us at
                  <a href="mailto:${supportEmail}" style="color: ${BRAND_PRIMARY}; text-decoration: none; font-weight: 600;">${supportEmail}</a>.
                </p>
                <p style="margin: 0; color: #94A3B8;">
                  © ${new Date().getFullYear()} SearchCraft Logistics. All rights reserved.
                </p>
              </td>
            </tr>

          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  try {
    const success = await sendEmail({
      to: referral.email,
      subject: `Application Received — SearchCraft Affiliate Partner Program`,
      html,
    });
    if (success) {
      logger.info(`${TAG} Submission email sent to ${referral.email}`);
    }
    return success;
  } catch (err: any) {
    logger.error(`${TAG} Failed to send submission email to ${referral.email}: ${err.message}`);
    return false;
  }
}

import axios from "axios";
import crypto from "crypto";

const BREVO_ENDPOINT = ["https:/", "api.brevo.com", "v3", "smtp", "email"].join("/");

export async function sendEmail({ to, subject, html, text }) {
  const senderEmail = process.env.SENDER_EMAIL || process.env.EMAIL_USER;

  if (!process.env.BREVO_API_KEY || !senderEmail) {
    console.log("========== EMAIL (DEV FALLBACK) ==========");
    console.log("To:", to);
    console.log("Subject:", subject);
    console.log("Text:", text || html);
    console.log("==========================================");
    return { dev: true };
  }

  try {
    const response = await axios.post(
      BREVO_ENDPOINT,
      {
        sender: {
          name: process.env.SENDER_NAME || "Thesis",
          email: senderEmail,
        },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      },
      {
        headers: {
          "api-key": process.env.BREVO_API_KEY,
          "Content-Type": "application/json",
        },
      }
    );

    return response.data;
  } catch (err) {
    console.error("Brevo email error:", err.response?.data || err.message);
    throw new Error(
      err.response?.data?.message || "Failed to send verification email"
    );
  }
}

export function generateOtp(length = 6) {
  let otp = "";
  for (let i = 0; i < length; i++) {
    otp += crypto.randomInt(0, 10).toString();
  }
  return otp;
}

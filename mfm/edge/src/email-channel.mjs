/**
 * Replaces Core's `notifications/infrastructure/email-channel.ts` in the Worker bundle.
 *
 * nodemailer's SMTP transport needs raw TCP sockets, so on Workers mail goes through an HTTP
 * email API. Supported today: Resend (`AURIC_EMAIL_PROVIDER=resend`, `AURIC_EMAIL_API_KEY`).
 * With no provider configured, the message is LOGGED and NOT sent, like Core's dev transport,
 * and the log says so plainly. Nothing pretends to have delivered mail.
 *
 * Called only from the outbox worker (the Cron Trigger), never inside a request.
 */
export function createEmailChannel(params) {
  const provider = (process.env.AURIC_EMAIL_PROVIDER ?? "").toLowerCase();
  const apiKey = process.env.AURIC_EMAIL_API_KEY;
  return {
    async send(message) {
      if (provider === "resend" && apiKey) {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({ from: params.from, to: [message.to], subject: message.subject, text: message.text, ...(message.html ? { html: message.html } : {}) }),
        });
        if (!res.ok) throw new Error(`Email provider rejected the message (HTTP ${res.status}).`);
        console.log(JSON.stringify({ level: 30, module: "email", msg: "email sent", subject: message.subject }));
        return;
      }
      console.log(JSON.stringify({ level: 40, module: "email", msg: "email NOT sent: no email provider configured (set AURIC_EMAIL_PROVIDER and AURIC_EMAIL_API_KEY)", subject: message.subject }));
    },
  };
}

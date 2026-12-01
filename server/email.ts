/**
 * Minimal transactional email sender.
 *
 * Two delivery paths, in priority order:
 *  1. SMTP (Gmail or any provider), e.g.:
 *       SMTP_HOST=smtp.gmail.com
 *       SMTP_PORT=465
 *       SMTP_USER=kambumbuke@gmail.com
 *       SMTP_PASS=<Gmail app password>
 *  2. An HTTP email API (Resend-compatible JSON payload):
 *       EMAIL_API_URL=https://api.resend.com/emails
 *       EMAIL_API_KEY=re_...
 *
 * Either way set the visible sender and app URL:
 *   EMAIL_FROM="Kambumbu <kambumbuke@gmail.com>"
 *   APP_URL=https://kambumbu.com
 *
 * Without credentials the message is logged to the server console so password
 * resets and verification can still be tested end to end in development.
 */
import nodemailer from 'nodemailer'
const EMAIL_API_URL = process.env.EMAIL_API_URL?.trim() ?? ''
const EMAIL_API_KEY = process.env.EMAIL_API_KEY?.trim() ?? ''
const EMAIL_FROM = process.env.EMAIL_FROM?.trim() || 'Kambumbu <no-reply@kambumbu.com>'
const SMTP_HOST = process.env.SMTP_HOST?.trim() ?? ''
const SMTP_PORT = Number(process.env.SMTP_PORT ?? 465)
const SMTP_USER = process.env.SMTP_USER?.trim() ?? ''
const SMTP_PASS = process.env.SMTP_PASS ?? ''
const smtpConfigured = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS)
const smtpTransport = smtpConfigured
  ? nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      // Fail fast: some hosts block outbound SMTP, and a signup must not hang.
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
    })
  : null

export const APP_URL = (process.env.APP_URL?.trim() || 'http://localhost:5173').replace(/\/$/, '')

/** Where replies and support requests should land. */
export const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL?.trim() || 'kambumbuke@gmail.com'

export const isEmailConfigured = () => smtpConfigured || Boolean(EMAIL_API_URL && EMAIL_API_KEY)

export const sendEmail = async (payload: {
  to: string
  subject: string
  text: string
  html?: string
}): Promise<{ delivered: boolean }> => {
  if (!isEmailConfigured()) {
    console.log(
      `[email] not configured — would send to ${payload.to}\n  subject: ${payload.subject}\n  ${payload.text.replace(/\n/g, '\n  ')}`,
    )
    return { delivered: false }
  }

  if (smtpTransport) {
    try {
      await smtpTransport.sendMail({
        from: EMAIL_FROM,
        to: payload.to,
        replyTo: SUPPORT_EMAIL,
        subject: payload.subject,
        text: payload.text,
        html: payload.html ?? `<p>${payload.text.replace(/\n/g, '<br />')}</p>`,
      })
      return { delivered: true }
    } catch (error) {
      console.error('[email] smtp send failed:', error instanceof Error ? error.message : error)
      return { delivered: false }
    }
  }

  try {
    const response = await fetch(EMAIL_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${EMAIL_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [payload.to],
        reply_to: SUPPORT_EMAIL,
        subject: payload.subject,
        text: payload.text,
        html: payload.html ?? `<p>${payload.text.replace(/\n/g, '<br />')}</p>`,
      }),
    })

    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      console.error(`[email] provider responded ${response.status}: ${detail.slice(0, 200)}`)
      return { delivered: false }
    }

    return { delivered: true }
  } catch (error) {
    console.error('[email] send failed:', error instanceof Error ? error.message : error)
    return { delivered: false }
  }
}

export const buildLink = (path: string, token: string) =>
  `${APP_URL}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`

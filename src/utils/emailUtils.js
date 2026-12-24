const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { config } = require('../config/environment');
const logger = require('../config/logger');

let transporter = null;

function isSmtpConfigured() {
  return Boolean(config.email.host && config.email.user && config.email.pass);
}

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.email.host,
      port: config.email.port,
      secure: config.email.secure,
      auth: { user: config.email.user, pass: config.email.pass },
    });
  }
  return transporter;
}

async function sendEmail({ to, subject, text, html }) {
  const message = { from: config.email.from, to, subject, text, html };

  if (!isSmtpConfigured()) {
    // Do not block auth flows when SMTP is missing. Store the message for local inspection.
    const emailLogPath = path.join(config.logs.dir, 'emails.log');
    fs.mkdirSync(config.logs.dir, { recursive: true });
    fs.appendFileSync(
      emailLogPath,
      `${JSON.stringify({ timestamp: new Date().toISOString(), to, subject, text })}\n`
    );
    logger.info('Email skipped (SMTP not configured); written to emails.log', { to, subject });
    return { skipped: true };
  }

  const info = await getTransporter().sendMail(message);
  logger.info('Email sent', { to, subject, messageId: info.messageId });
  return info;
}

function verificationEmailTemplate({ firstName, link }) {
  return {
    subject: 'Verify your WorkSphere email address',
    text: `Hello ${firstName},\n\nVerify your email address using this link:\n${link}\n\nIf you did not create a WorkSphere account, ignore this email.`,
    html: `<p>Hello ${firstName},</p><p>Verify your email address using this link:</p><p><a href="${link}">${link}</a></p>`,
  };
}

function passwordResetEmailTemplate({ firstName, link }) {
  return {
    subject: 'Reset your WorkSphere password',
    text: `Hello ${firstName},\n\nReset your password using this link:\n${link}\n\nThis link expires soon. If you did not request a password reset, ignore this email.`,
    html: `<p>Hello ${firstName},</p><p>Reset your password using this link:</p><p><a href="${link}">${link}</a></p>`,
  };
}

module.exports = { sendEmail, isSmtpConfigured, verificationEmailTemplate, passwordResetEmailTemplate };

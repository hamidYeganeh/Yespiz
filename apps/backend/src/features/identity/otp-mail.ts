import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createTransport } from 'nodemailer';

@Injectable()
export class OtpMail {
  async send(to: string, otp: string) {
    return this.deliver(
      to,
      'Yespiz · Bestätigungscode',
      'Dein Yespiz-Code ist ' + otp + '. Er ist 5 Minuten gültig.',
    );
  }
  invite(to: string, url: string) {
    return this.deliver(
      to,
      'Yespiz · Admin-Einladung',
      'Deine Einladung ist 30 Minuten gültig. Öffne diesen Link nur, wenn du die Einladung erwartet hast.\n\n' +
        url,
    );
  }
  private async deliver(to: string, subject: string, text: string) {
    const key = process.env.RESEND_API_KEY?.trim();
    if (key) {
      const from = process.env.RESEND_FROM?.trim();
      if (!from) throw new ServiceUnavailableException('Resend sender missing');
      if (process.env.YESPIZ_CATALOG_ONLY === '1' || /@resend\.dev>?$/i.test(from)) {
        const owner = process.env.FIRST_ADMIN_EMAIL?.trim().toLowerCase();
        if (!owner || to.trim().toLowerCase() !== owner)
          throw new ServiceUnavailableException('Email delivery restricted');
      }
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          redirect: 'error',
          headers: {
            Authorization: 'Bearer ' + key,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ from, to: [to], subject, text }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok || !(await response.json()).id) throw new Error();
        return;
      } catch {
        throw new ServiceUnavailableException('Email delivery failed');
      }
    }
    const { SMTP_URL, SMTP_FROM } = process.env;
    if (!SMTP_URL || !SMTP_FROM)
      throw new ServiceUnavailableException('Email delivery not configured');
    const transport = createTransport(SMTP_URL, {
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    try {
      await transport.sendMail({
        from: SMTP_FROM,
        to,
        subject,
        text,
      });
    } catch {
      throw new ServiceUnavailableException('Email delivery failed');
    } finally {
      transport.close();
    }
  }
}

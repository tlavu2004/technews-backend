import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';

@Injectable()
export class PasswordResetMailer {
  private readonly transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_PASS },
  });

  async sendCode(to: string, code: string): Promise<void> {
    await this.transporter.sendMail({
      from: process.env.GMAIL_USER,
      to,
      subject: 'Password Reset Verification Code',
      text: `Your verification code is: ${code}\nThis code expires in 10 minutes.`,
    });
  }
}


import 'dotenv/config';
import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT),
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

try {
  await transporter.verify();
  console.log('SMTP connection successful!');

  await transporter.sendMail({
    from: process.env.SMTP_USER,
    to: process.env.REPORT_EMAIL,
    subject: 'Student Dinner Portal - Test Email',
    text: 'Congratulations! Your email configuration is working.'
  });

  console.log('Test email sent successfully!');
} catch (error) {
  console.error('Email test failed:', error.message);
}

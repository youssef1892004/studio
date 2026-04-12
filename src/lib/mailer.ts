import nodemailer from 'nodemailer';

export const transporter = nodemailer.createTransport({
  host: "mail.ghaymah.cloud",
  port: 465,
  secure: true,
  auth: {
    user: "noreply@muejam.com", 
    pass: "youssef#2004.1.1.Y" 
  }
});

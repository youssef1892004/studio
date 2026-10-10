import { NextResponse } from 'next/server';
import { transporter } from '@/lib/mailer';
import { generateSecureOtp, checkSendRateLimit, getClientIp } from '@/lib/otp-security';

export async function POST(request: Request) {
  try {
    const { email } = await request.json();

    if (!email || typeof email !== 'string') {
      return NextResponse.json({ success: false, message: "البريد الإلكتروني مطلوب" }, { status: 400 });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const clientIp = getClientIp(request);

    // Rate limit by email (max 3 requests per 5 minutes)
    const emailLimit = checkSendRateLimit(`email:${normalizedEmail}`, 3, 5 * 60 * 1000);
    if (!emailLimit.allowed) {
      return NextResponse.json({ 
        success: false, 
        message: "لقد تجاوزت الحد المسموح من المحاولات لهذا البريد. يرجى الانتظار قليلاً." 
      }, { status: 429 });
    }

    // Rate limit by IP (max 10 requests per 10 minutes)
    const ipLimit = checkSendRateLimit(`ip:${clientIp}`, 10, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json({ 
        success: false, 
        message: "لقد تجاوزت الحد المسموح من الطلبات. يرجى الانتظار قليلاً." 
      }, { status: 429 });
    }

    // 1. Generate cryptographically secure 6-digit OTP
    const otp = generateSecureOtp();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes validity

    // 2. تحديث جدول الـ users في Hasura بالـ OTP الجديد
    // استخدمت HASURA_GRAPHQL_URL بدلاً من HASURA_PROJECT_ENDPOINT
    const hasuraResponse = await fetch(process.env.HASURA_GRAPHQL_URL!, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
      },
      body: JSON.stringify({
        query: `
          mutation SetUserOTP($email: citext!, $otp: String!, $expires: timestamptz!) {
            update_auth_users(
              where: {email: {_eq: $email}},
              _set: {otp_hash: $otp, otp_hash_expires_at: $expires}
            ) {
              affected_rows
            }
          }
        `,
        variables: { email, otp, expires: expiresAt.toISOString() },
      }),
    });

    const hasuraData = await hasuraResponse.json();
    if (hasuraData.errors) {
      console.error(hasuraData.errors);
      throw new Error("حدث خطأ أثناء تحديث الكود في قاعدة البيانات");
    }
    if (hasuraData.data?.update_auth_users?.affected_rows === 0) {
      // Don't send email if user not found. Return error instead.
      return NextResponse.json({ success: false, message: "المستخدم غير موجود" }, { status: 400 });
    }

    // 3. إرسال الإيميل الفعلي
    await transporter.sendMail({
      from: '"MueJam Support" <noreply@muejam.com>',
      to: email,
      subject: "كود تفعيل حسابك في معجم",
      html: `
        <!DOCTYPE html>
        <html lang="ar"dir="rtl" >
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>كود تفعيل حسابك - معجم</title>
        </head>
        <body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f8fafc;">
          <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 40px 20px;">
            <tr>
              <td align="center">
                <table width="100%" max-width="600" border="0" cellspacing="0" cellpadding="0" style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06); overflow: hidden; max-width: 600px;">
                  <tr>
                    <td align="center" style="padding: 40px 20px; background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);">
                      <img src="https://muejam.com/logo.svg" alt="Muejam Logo" height="50" style="display: block; border: 0;" />
                      <h1 style="color: #ffffff; margin: 15px 0 0 0; font-size: 28px; font-weight: 800;">Muejam <span style="color: #00A6FB;">Studio</span></h1>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding: 40px 30px;">
                      <h2 style="color: #334155; margin-top: 0; margin-bottom: 24px; font-size: 24px;">مرحباً بك في منصة معجم 🚀</h2>
                      <p style="color: #64748b; font-size: 16px; line-height: 1.6; margin-bottom: 32px;">لقد تلقينا طلباً لتوثيق بريدك الإلكتروني. يرجى استخدام رمز التحقق التالي لإكمال العملية:</p>
                      
                      <div style="background-color: #f1f5f9; border: 2px dashed #cbd5e1; border-radius: 12px; padding: 24px; margin-bottom: 32px;">
                        <span style="font-size: 36px; font-weight: 900; letter-spacing: 12px; color: #00A6FB;">${otp}</span>
                      </div>
                      
                      <p style="color: #94a3b8; font-size: 14px; margin-bottom: 0;">هذا الرمز صالح لمدة <strong style="color: #64748b;">15 دقيقة</strong> فقط. إذا لم تطلب هذا الرمز، يمكنك تجاهل هذه الرسالة بأمان.</p>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding: 24px; background-color: #f8fafc; border-top: 1px solid #e2e8f0;">
                      <p style="color: #94a3b8; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Muejam. جميع الحقوق محفوظة.</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `
    });

    return NextResponse.json({ success: true, message: "تم إرسال الكود بنجاح" });

  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

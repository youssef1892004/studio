import { NextResponse } from 'next/server';
import { transporter } from '@/lib/mailer';

export async function POST(request: Request) {
  try {
    // 1. استلام البيانات اللي Hasura بعتتها (email و otp)
    const body = await request.json();
    const { email, otp } = body.input;

    // 2. طلب بيانات المستخدم من Hasura للتأكد (باستخدام Admin Secret)
    // تم هنا استخدام HASURA_GRAPHQL_URL بدلاً من HASURA_PROJECT_ENDPOINT لتوافق مع متغيرات البيئة لديك
    const hasuraResponse = await fetch(process.env.HASURA_GRAPHQL_URL as string, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET as string,
      },
      body: JSON.stringify({
        query: `
          query GetUserOTP($email: citext!) {
            users(where: {email: {_eq: $email}}) {
              id
              otpHash
              otpHashExpiresAt
            }
          }
        `,
        variables: { email },
      }),
    });

    const { data } = await hasuraResponse.json();
    const user = data?.users[0];

    // 3. التحقق من صحة الكود والوقت
    if (!user) {
      return NextResponse.json({ success: false, message: "المستخدم غير موجود" }, { status: 400 });
    }

    const now = new Date();
    const expiresAt = new Date(user.otpHashExpiresAt);

    if (user.otpHash !== otp) {
      return NextResponse.json({ success: false, message: "الكود غير صحيح" }, { status: 400 });
    }

    if (now > expiresAt) {
      return NextResponse.json({ success: false, message: "انتهت صلاحية الكود" }, { status: 400 });
    }

    // 4. تحديث حالة المستخدم لـ Verified (بما إن الكود صح)
    await fetch(process.env.HASURA_GRAPHQL_URL as string, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET as string,
      },
      body: JSON.stringify({
        query: `
          mutation UpdateUserVerified($email: citext!) {
            updateUsers(
              where: {email: {_eq: $email}},
              _set: {emailVerified: true, otpHash: null}
            ) {
              affected_rows
            }
          }
        `,
        variables: { email },
      }),
    });

    // 5. إرسال إيميل الشكر الترحيبي
    // Using a `.catch()` so that if the email fails, the API doesn't throw a 500
    // and successfully verifies the user nonetheless.
    transporter.sendMail({
      from: '"MueJam Support" <noreply@muejam.com>',
      to: email,
      subject: "مرحباً بك في أسرة معجم! 🎉",
      html: `
        <!DOCTYPE html>
        <html lang="ar" dir="rtl">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>مرحباً بك في معجم</title>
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
                      <h2 style="color: #334155; margin-top: 0; margin-bottom: 24px; font-size: 24px;">شكراً لتسجيلك في منصة معجم 🚀</h2>
                      <p style="color: #64748b; font-size: 16px; line-height: 1.6; margin-bottom: 24px;">يسعدنا جداً انضمامك إلى مجتمع معجم. لقد تم تأكيد بريدك الإلكتروني بنجاح وحسابك أصبح جاهزاً بالكامل الآن.</p>
                      
                      <div style="background-color: #f1f5f9; border-left: 4px solid #00A6FB; padding: 20px; margin-bottom: 32px; text-align: right;">
                        <p style="color: #334155; font-size: 15px; margin: 0; line-height: 1.5;">إذا واجهتك أي مشكلة أو كان لديك أي استفسار، فلا تتردد بالتواصل معنا فوراً عبر البريد التالي:<br/>
                        <a href="mailto:support@muejam.com" style="color: #00A6FB; font-weight: bold; text-decoration: none; margin-top: 8px; display: inline-block;">support@muejam.com</a></p>
                      </div>
                      
                      <a href="https://studio.muejam.com/projects" style="display: inline-block; background-color: #00A6FB; color: #ffffff; padding: 14px 32px; border-radius: 8px; font-size: 16px; font-weight: bold; text-decoration: none; box-shadow: 0 4px 6px rgba(0, 166, 251, 0.25);">ابدأ رحلتك الآن</a>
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
    }).catch(err => {
      console.error("Failed to send welcome email:", err);
    });

    // الرد النهائي اللي Hasura بتستناه
    return NextResponse.json({
      success: true,
      message: "تم تفعيل حسابك بنجاح!"
    });

  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

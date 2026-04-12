import { NextResponse } from 'next/server';
import { transporter } from '@/lib/mailer';

const rateLimitMap = new Map<string, { count: number; lastTime: number }>();

function checkRateLimit(email: string): boolean {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000; // 5 minutes
  const maxRequests = 3; // Max 3 requests per 5 min

  const record = rateLimitMap.get(email);
  if (!record) {
    rateLimitMap.set(email, { count: 1, lastTime: now });
    return true; 
  }

  if (now - record.lastTime > windowMs) {
    rateLimitMap.set(email, { count: 1, lastTime: now });
    return true;
  }

  if (record.count >= maxRequests) {
    return false; 
  }

  record.count += 1;
  record.lastTime = now;
  return true;
}

export async function POST(request: Request) {
  try {
    const { email } = await request.json(); // بنستلم الإيميل بس

    if (!checkRateLimit(email)) {
      return NextResponse.json({ success: false, message: "لقد تجاوزت الحد المسموح من المحاولات. يرجى الانتظار قليلاً." }, { status: 429 });
    }

    // 1. توليد كود عشوائي من 6 أرقام
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // صالح لـ 15 دقيقة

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
            updateUsers(
              where: {email: {_eq: $email}},
              _set: {otpHash: $otp, otpHashExpiresAt: $expires}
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
    if (hasuraData.data?.updateUsers?.affected_rows === 0) {
      // Don't send email if user not found. Return error instead.
      return NextResponse.json({ success: false, message: "المستخدم غير موجود" }, { status: 400 });
    }

    // 3. إرسال الإيميل الفعلي
    await transporter.sendMail({
      from: '"MueJam Support" <noreply@muejam.com>',
      to: email,
      subject: "كود تفعيل حسابك في معجم",
      html: `
        <div dir="rtl" style="font-family: sans-serif; text-align: center;">
          <h2 style="color: #333;">أهلاً بك في منصة معجم</h2>
          <p>كود التحقق الخاص بك هو:</p>
          <div style="background: #f4f4f4; padding: 20px; font-size: 32px; font-weight: bold; letter-spacing: 10px; color: #0070f3; display: inline-block; border-radius: 10px;">
            ${otp}
          </div>
          <p style="color: #666; margin-top: 20px;">هذا الكود صالح لمدة 15 دقيقة فقط.</p>
        </div>
      `
    });

    return NextResponse.json({ success: true, message: "تم إرسال الكود بنجاح" });

  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { timingSafeCompare, checkVerifyAttempts, recordFailedAttempt, clearFailedAttempts, getClientIp } from '@/lib/otp-security';

export async function POST(request: Request) {
  try {
    const { email, otp, newPassword } = await request.json();

    if (!email || !otp || !newPassword) {
      return NextResponse.json({ success: false, message: 'الرجاء توفير جميع البيانات' }, { status: 400 });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const clientIp = getClientIp(request);
    const emailKey = `reset:email:${normalizedEmail}`;
    const ipKey = `reset:ip:${clientIp}`;

    // Rate limiting / brute-force protection
    const emailCheck = checkVerifyAttempts(emailKey);
    if (!emailCheck.allowed) {
      return NextResponse.json({ 
        success: false, 
        message: "تم تجاوز الحد الأقصى للمحاولات الخاطئة. تم قفل الحساب لمدة 15 دقيقة لدواعي الأمان." 
      }, { status: 429 });
    }

    const ipCheck = checkVerifyAttempts(ipKey);
    if (!ipCheck.allowed) {
      return NextResponse.json({ 
        success: false, 
        message: "تم تجاوز الحد الأقصى للمحاولات من عنوانك. يرجى الانتظار قليلاً." 
      }, { status: 429 });
    }

    if (newPassword.length < 8) {
      return NextResponse.json({ success: false, message: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.' }, { status: 400 });
    }

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[a-zA-Z\d\w\W]{8,}$/;
    if (!passwordRegex.test(newPassword)) {
      return NextResponse.json({ success: false, message: 'يجب أن تحتوي كلمة المرور على 8 أحرف على الأقل، وحرف كبير وصغير ورقم.' }, { status: 400 });
    }

    // 1. طلب بيانات المستخدم للتحقق من الكود
    const hasuraResponse = await fetch(process.env.HASURA_GRAPHQL_URL!, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
      },
      body: JSON.stringify({
        query: `
          query GetUserOTP($email: citext!) {
            auth_users(where: {email: {_eq: $email}}) {
              id
              otp_hash
              otp_hash_expires_at
            }
          }
        `,
        variables: { email: normalizedEmail },
      }),
    });

    const { data } = await hasuraResponse.json();
    const user = data?.auth_users?.[0];

    if (!user || !user.otp_hash) {
      recordFailedAttempt(emailKey);
      recordFailedAttempt(ipKey);
      return NextResponse.json({ success: false, message: "المستخدم غير موجود أو الكود منتهي" }, { status: 400 });
    }

    const now = new Date();
    const expiresAt = new Date(user.otp_hash_expires_at);

    if (now > expiresAt) {
      return NextResponse.json({ success: false, message: "انتهت صلاحية الكود" }, { status: 400 });
    }

    if (!timingSafeCompare(user.otp_hash, String(otp))) {
      recordFailedAttempt(emailKey);
      recordFailedAttempt(ipKey);
      return NextResponse.json({ success: false, message: "الكود غير صحيح" }, { status: 400 });
    }

    // Clear failed attempts upon success
    clearFailedAttempts(emailKey);
    clearFailedAttempts(ipKey);

    // 2. تحديث كلمة المرور ومسح الكود
    const passwordHash = await bcrypt.hash(newPassword, 10);

    const updateResponse = await fetch(process.env.HASURA_GRAPHQL_URL!, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
      },
      body: JSON.stringify({
        query: `
          mutation UpdateUserPassword($email: citext!, $passwordHash: String!) {
            update_auth_users(
              where: {email: {_eq: $email}},
              _set: {password_hash: $passwordHash, email_verified: true, otp_hash: null}
            ) {
              affected_rows
            }
          }
        `,
        variables: { email, passwordHash },
      }),
    });

    const updateData = await updateResponse.json();
    if (updateData.errors) {
      throw new Error(updateData.errors[0].message);
    }

    return NextResponse.json({ success: true, message: "تم تغيير كلمة المرور بنجاح" });

  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

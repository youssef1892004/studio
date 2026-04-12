import { NextResponse } from 'next/server';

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

    // الرد النهائي اللي Hasura بتستناه
    return NextResponse.json({
      success: true,
      message: "تم تفعيل حسابك بنجاح!"
    });

  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

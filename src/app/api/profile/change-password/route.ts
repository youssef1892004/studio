import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';
import { getUserId } from '@/lib/server-auth';

const GET_USER_PASSWORD = `
  query GetUserPassword($userId: uuid!) {
    auth_users(where: {id: {_eq: $userId}}) {
      password_hash
    }
  }
`;

const UPDATE_PASSWORD = `
  mutation UpdatePassword($userId: uuid!, $passwordHash: String!) {
    update_auth_users(
      where: {id: {_eq: $userId}},
      _set: {password_hash: $passwordHash}
    ) {
      affected_rows
    }
  }
`;

export async function POST(req: NextRequest) {
    const userId = getUserId(req);

    if (!userId) {
        return NextResponse.json({ success: false, message: 'غير مصرح بك' }, { status: 401 });
    }

    try {
        const { oldPassword, newPassword } = await req.json();

        if (!oldPassword || !newPassword) {
             return NextResponse.json({ success: false, message: 'الرجاء توفير جميع البيانات' }, { status: 400 });
        }

        if (newPassword.length < 8) {
            return NextResponse.json({ success: false, message: 'كلمة المرور الجديدة قصيرة جداً' }, { status: 400 });
        }

        // 1. Get current password hash
        const getResponse = await fetch(process.env.HASURA_GRAPHQL_URL!, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
            },
            body: JSON.stringify({
                query: GET_USER_PASSWORD,
                variables: { userId },
            }),
        });

        const data = await getResponse.json();
        const user = data.data?.auth_users?.[0];

        if (!user) {
            return NextResponse.json({ success: false, message: 'المستخدم غير موجود' }, { status: 400 });
        }

        // 2. Verify old password
        const isMatch = await bcrypt.compare(oldPassword, user.password_hash);
        if (!isMatch) {
            return NextResponse.json({ success: false, message: 'كلمة المرور الحالية غير صحيحة' }, { status: 400 });
        }

        // 3. Hash new password and save
        const newPasswordHash = await bcrypt.hash(newPassword, 10);

        const updateResponse = await fetch(process.env.HASURA_GRAPHQL_URL!, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
            },
            body: JSON.stringify({
                query: UPDATE_PASSWORD,
                variables: { userId, passwordHash: newPasswordHash },
            }),
        });

        const updateData = await updateResponse.json();
        if (updateData.errors) {
            return NextResponse.json({ success: false, message: 'فشل حفظ كلمة المرور' }, { status: 500 });
        }

        return NextResponse.json({ success: true, message: 'تم تغيير كلمة المرور بنجاح' });
    } catch (error: any) {
        console.error(error);
        return NextResponse.json({ success: false, message: 'خطأ داخلي في الخادم' }, { status: 500 });
    }
}

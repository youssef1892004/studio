import { NextResponse } from 'next/server';
import { NextRequest } from 'next/server';
import { getUserId } from '@/lib/server-auth';

const UPDATE_AVATAR = `
  mutation UpdateAvatar($userId: uuid!, $avatarUrl: String!) {
    update_auth_users(
      where: {id: {_eq: $userId}},
      _set: {avatar_url: $avatarUrl}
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
        const { avatarBase64 } = await req.json();

        if (!avatarBase64) {
             return NextResponse.json({ success: false, message: 'الصورة مطلوبة' }, { status: 400 });
        }

        // Extremely basic size validation just to be safe. E.g. limit to approx 2MB string.
        // Base64 is roughly 1.33x the binary size, so 2MB * 1.33 => ~2.6M characters.
        if (avatarBase64.length > 5 * 1024 * 1024) {
             return NextResponse.json({ success: false, message: 'حجم الصورة كبير جداً، الحد الأقصى المسموح هو 2MB.' }, { status: 400 });
        }

        const response = await fetch(process.env.HASURA_GRAPHQL_URL!, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
            },
            body: JSON.stringify({
                query: UPDATE_AVATAR,
                variables: { userId, avatarUrl: avatarBase64 },
            }),
        });

        const data = await response.json();
        if (data.errors) {
            console.error("GraphQL Error:", data.errors);
            return NextResponse.json({ success: false, message: 'فشل حفظ الصورة' }, { status: 500 });
        }

        return NextResponse.json({ success: true, message: 'تم تحديث الصورة بنجاح', avatarUrl: avatarBase64 });
    } catch (error: any) {
        console.error("Avatar Upload Error:", error);
        return NextResponse.json({ success: false, message: 'خطأ داخلي في الخادم' }, { status: 500 });
    }
}

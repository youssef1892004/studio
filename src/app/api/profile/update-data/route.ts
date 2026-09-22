import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';

const UPDATE_USER_MUTATION = `
  mutation UpdateUserProfile($userId: uuid!, $displayName: String!, $phoneNumber: String) {
    update_auth_users(
      where: {id: {_eq: $userId}},
      _set: {display_name: $displayName, phone_number: $phoneNumber}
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
        const { displayName, phoneNumber } = await req.json();

        if (!displayName) {
             return NextResponse.json({ success: false, message: 'الاسم مطلوب' }, { status: 400 });
        }

        const response = await fetch(process.env.HASURA_GRAPHQL_URL!, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET!,
            },
            body: JSON.stringify({
                query: UPDATE_USER_MUTATION,
                variables: { userId, displayName, phoneNumber },
            }),
        });

        const data = await response.json();
        if (data.errors) {
            console.error(data.errors);
            return NextResponse.json({ success: false, message: 'حدث خطأ أثناء تحديث البيانات' }, { status: 500 });
        }

        return NextResponse.json({ success: true, message: 'تم تحديث البيانات بنجاح' });
    } catch (error: any) {
        console.error(error);
        return NextResponse.json({ success: false, message: 'خطأ غير متوقع' }, { status: 500 });
    }
}

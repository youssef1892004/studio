import { NextRequest, NextResponse } from 'next/server';
import { readSuperAdminPreAuth } from '@/server/auth/super-admin-session';
import { startSuperAdminEnrollment, auditSuperAdminEvent } from '@/server/auth/super-admin-mfa';

export async function POST(req: NextRequest) {
  const auth = readSuperAdminPreAuth(req);
  if (!auth) return NextResponse.json({ message: 'انتهت جلسة التحقق. ابدأ تسجيل الدخول مجددًا.' }, { status: 401 });
  try {
    const enrollment = await startSuperAdminEnrollment();
    return NextResponse.json({ success: true, otpauthUri: enrollment.uri });
  } catch (error) {
    await auditSuperAdminEvent('mfa_enrollment','failure').catch(() => undefined);
    return NextResponse.json({ message: error instanceof Error ? error.message : 'تعذر إعداد MFA.' }, { status: 503 });
  }
}

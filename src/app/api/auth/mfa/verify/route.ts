import { NextRequest, NextResponse } from 'next/server';
import { readSuperAdminPreAuth, completeSuperAdminSession } from '@/server/auth/super-admin-session';
import { auditSuperAdminEvent, notifySuperAdminLogin, verifyAndConsumeSuperAdminMfa } from '@/server/auth/super-admin-mfa';

export async function POST(req: NextRequest) {
  const auth = readSuperAdminPreAuth(req);
  if (!auth) return NextResponse.json({ message: 'انتهت جلسة التحقق. ابدأ تسجيل الدخول مجددًا.' }, { status: 401 });
  let code = '';
  try { code = String((await req.json())?.code || ''); } catch { /* malformed request is rejected below */ }
  if (!code || code.length > 32) return NextResponse.json({ message: 'أدخل رمز التحقق.' }, { status: 400 });
  try {
    const result = await verifyAndConsumeSuperAdminMfa(code);
    if (!result.ok) {
      const status = result.reason === 'MFA_RATE_LIMITED' ? 429 : result.reason === 'MFA_SETUP_REQUIRED' ? 409 : 401;
      return NextResponse.json({ message: result.reason }, { status });
    }
    const response = completeSuperAdminSession(auth, result.recoveryCodes);
    await auditSuperAdminEvent('authenticated_session','success').catch(() => undefined);
    await notifySuperAdminLogin().catch(async () => {
      await auditSuperAdminEvent('login_notification','failure').catch(() => undefined);
    });
    return response;
  } catch {
    await auditSuperAdminEvent('mfa_verification','failure').catch(() => undefined);
    return NextResponse.json({ message: 'تعذر إكمال التحقق الأمني.' }, { status: 503 });
  }
}

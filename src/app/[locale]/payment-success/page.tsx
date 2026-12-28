'use client';

import { useEffect, useState, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle, Loader, AlertTriangle, XCircle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import SupportAndRefundNotice from '@/components/payments/SupportAndRefundNotice';

type Status = 'processing' | 'completed' | 'declined' | 'failed';

function PaymentSuccessContent() {
  const searchParams = useSearchParams();
  const { refreshSubscription, subscription, token } = useAuth();
  const [status, setStatus] = useState<Status>('processing');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transactionId, setTransactionId] = useState<string | null>(null);
  const attempts = useRef(0);
  const maxAttempts = 6;

  const orderId = searchParams.get('orderId');
  const statusParam = searchParams.get('status');
  const isSuccessParam = searchParams.get('success');
  const gatewayMessage = searchParams.get('data.message') || searchParams.get('message');

  useEffect(() => {
    if (isSuccessParam === 'false' || statusParam === 'failed' || statusParam === 'rejected' || statusParam === 'cancelled') {
      setStatus('declined');
      if (gatewayMessage) {
        setErrorMessage(gatewayMessage);
      }
    }
  }, [isSuccessParam, statusParam, gatewayMessage]);

  useEffect(() => {
    if (status === 'declined' || status === 'completed') return;

    const checkOrder = async () => {
      if (orderId && token) {
        try {
          const res = await fetch('/api/user/payments', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = await res.json();
            const match = (data.payments || []).find((p: any) => p.transaction_id === orderId);
            if (match) {
              if (match.status === 'paid' || match.status === 'successful') {
                setTransactionId(match.paymob_transaction_id || match.transaction_id);
                setStatus('completed');
                refreshSubscription();
                return true;
              }
              if (match.status === 'failed' || match.status === 'rejected') {
                setStatus('declined');
                return true;
              }
            }
          }
        } catch {
          // Ignore transient polling error
        }
      }
      refreshSubscription();
      return false;
    };

    const interval = setInterval(async () => {
      if (attempts.current >= maxAttempts) {
        clearInterval(interval);
        setStatus((prev) => (prev === 'processing' ? 'failed' : prev));
        return;
      }
      attempts.current += 1;
      await checkOrder();
    }, 2000);

    checkOrder();
    return () => clearInterval(interval);
  }, [orderId, token, refreshSubscription, status]);

  useEffect(() => {
    if (!orderId && isSuccessParam !== 'false' && subscription && subscription.active) {
      setStatus('completed');
    }
  }, [subscription, isSuccessParam, orderId]);

  const renderContent = () => {
    switch (status) {
      case 'processing':
        return (
          <>
            <Loader className="w-16 h-16 text-blue-500 mx-auto mb-4 animate-spin" />
            <h1 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">جاري تأكيد الدفع...</h1>
            <p className="text-gray-600 dark:text-gray-300 mb-6">
              نقوم بالتحقق من العملية وتحديث رصيدك واشتراكك. قد يستغرق هذا بضع ثوانٍ.
            </p>
          </>
        );
      case 'completed':
        return (
          <>
            <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
            <h1 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">تم الدفع بنجاح!</h1>
            <p className="text-gray-600 dark:text-gray-300 mb-4">
              تم تفعيل الباقة / الرصيد بنجاح وإرسال الإيصال إلى بريدك الإلكتروني.
            </p>
            {transactionId && (
              <p className="text-xs font-mono bg-gray-100 dark:bg-gray-900 px-3 py-2 rounded-lg mb-6 text-gray-700 dark:text-gray-300">
                رقم المعاملة: {transactionId}
              </p>
            )}
            <Link
              href="/ar/projects"
              className="inline-block px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors mb-6"
            >
              الانتقال إلى مشاريعي
            </Link>
          </>
        );
      case 'declined':
        return (
          <>
            <XCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
            <h1 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">تعذر إتمام الدفع</h1>
            <p className="text-gray-600 dark:text-gray-300 mb-6 text-sm leading-relaxed">
              {errorMessage || 'لم تكتمل العملية أو تم رفضها. لم يتم تفعيل الاشتراك.'}
            </p>
            <div className="flex flex-col gap-3 mb-6">
              <Link
                href="/ar/pricing"
                className="px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors"
              >
                المحاولة مرة أخرى
              </Link>
              <Link href="/ar/projects" className="px-6 py-2 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400">
                العودة للمشاريع
              </Link>
            </div>
          </>
        );
      case 'failed':
        return (
          <>
            <AlertTriangle className="w-16 h-16 text-yellow-500 mx-auto mb-4" />
            <h1 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">بانتظار تأكيد الدفع</h1>
            <p className="text-gray-600 dark:text-gray-300 mb-6 text-sm leading-relaxed">
              إذا قمت بالتحويل اليدوي (إنستاباي / فودافون كاش) أو تأخر التفعيل التلقائي، سيتم مراجعة طلبك وتفعيله، ويمكنك متابعة الحالة من صفحة المدفوعات في البروفايل أو التواصل معنا.
            </p>
            <Link
              href="/ar/settings"
              className="inline-block px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors mb-6"
            >
              متابعة الفواتير في البروفايل
            </Link>
          </>
        );
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl text-center max-w-lg w-full transition-all duration-300">
      {renderContent()}
      <SupportAndRefundNotice locale="ar" compact />
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900 px-4">
      <Suspense
        fallback={
          <div className="bg-white dark:bg-gray-800 p-8 rounded-lg shadow-xl text-center max-w-md">
            <Loader className="w-16 h-16 text-blue-500 mx-auto mb-4 animate-spin" />
            <h1 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">جاري التحميل...</h1>
          </div>
        }
      >
        <PaymentSuccessContent />
      </Suspense>
    </div>
  );
}

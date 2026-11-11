'use client';

import { useEffect, useState, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle, Loader, AlertTriangle, XCircle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

type Status = 'processing' | 'completed' | 'declined' | 'failed';

function PaymentSuccessContent() {
    const searchParams = useSearchParams();
    const { refreshSubscription, subscription } = useAuth();
    const [status, setStatus] = useState<Status>('processing');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const attempts = useRef(0);
    const maxAttempts = 5;

    const isSuccessParam = searchParams.get('success');
    const paymobMessage = searchParams.get('data.message') || searchParams.get('message');

    // Check query params from payment provider first
    useEffect(() => {
        if (isSuccessParam === 'false') {
            setStatus('declined');
            if (paymobMessage) {
                setErrorMessage(paymobMessage === 'Invalid credentials.' 
                    ? 'تعذر قبول البطاقة البنكية من قبل بوابة البنك (Invalid credentials). يرجى التأكد من تفعيل البطاقة أو تجربة الدفع بالمحفظة الإلكترونية.'
                    : paymobMessage);
            }
        }
    }, [isSuccessParam, paymobMessage]);

    // Effect to start and manage the polling interval when not declined
    useEffect(() => {
        if (isSuccessParam === 'false') return;

        const interval = setInterval(() => {
            if (status === 'completed' || attempts.current >= maxAttempts) {
                clearInterval(interval);
                if (status !== 'completed' && status !== 'declined') {
                    setStatus('failed');
                }
                return;
            }

            console.log(`Polling for subscription... Attempt ${attempts.current + 1}`);
            refreshSubscription();
            attempts.current += 1;

        }, 2000); // Poll every 2 seconds

        return () => clearInterval(interval);
    }, [refreshSubscription, status, isSuccessParam]);

    // Effect to react to the subscription data changing
    useEffect(() => {
        // If query explicitly failed, do not mark completed
        if (isSuccessParam === 'false') return;

        // If we get a valid and active subscription and payment was not failed
        if (subscription && subscription.active && isSuccessParam !== 'false') {
            setStatus('completed');
        }
    }, [subscription, isSuccessParam]);

    const renderContent = () => {
        switch (status) {
            case 'processing':
                return (
                    <>
                        <Loader className="w-16 h-16 text-blue-500 mx-auto mb-4 animate-spin" />
                        <h1 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">جاري معالجة الدفع...</h1>
                        <p className="text-gray-600 dark:text-gray-300">نقوم بتحديث اشتراكك. قد يستغرق هذا بضع ثوانٍ.</p>
                    </>
                );
            case 'completed':
                return (
                    <>
                        <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
                        <h1 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">تم الدفع بنجاح!</h1>
                        <p className="text-gray-600 dark:text-gray-300 mb-6">تم تفعيل اشتراكك بنجاح. يمكنك الآن الاستمتاع بجميع مزايا خطتك الجديدة.</p>
                        <Link href="/projects" className="px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors">
                            الانتقال إلى مشاريعي
                        </Link>
                    </>
                );
            case 'declined':
                return (
                    <>
                        <XCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
                        <h1 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">فشلت عملية الدفع</h1>
                        <p className="text-gray-600 dark:text-gray-300 mb-6 text-sm leading-relaxed">
                            {errorMessage || 'تم رفض العملية من قبل بوابة الدفع. لم يتم خصم أي مبالغ.'}
                        </p>
                        <div className="flex flex-col gap-3">
                            <Link href="/ar/pricing" className="px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors">
                                تجربة وسيلة دفع أخرى (المحفظة الإلكترونية)
                            </Link>
                            <Link href="/projects" className="px-6 py-2 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400">
                                العودة للمشاريع
                            </Link>
                        </div>
                    </>
                );
            case 'failed':
                return (
                    <>
                        <AlertTriangle className="w-16 h-16 text-yellow-500 mx-auto mb-4" />
                        <h1 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">حدث تأخير في التفعيل</h1>
                        <p className="text-gray-600 dark:text-gray-300 mb-6">لقد استلمنا دفعتك بنجاح، ولكننا نواجه تأخيراً في تفعيل اشتراكك تلقائياً. يرجى التحقق من صفحة مشاريعك خلال دقيقة.</p>
                        <Link href="/projects" className="px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors">
                            الانتقال إلى مشاريعي
                        </Link>
                    </>
                );
        }
    };

    return (
        <div className="bg-white dark:bg-gray-800 p-8 rounded-lg shadow-xl text-center max-w-md transition-all duration-300">
            {renderContent()}
        </div>
    );
}

export default function PaymentSuccessPage() {
    return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900">
            <Suspense fallback={
                <div className="bg-white dark:bg-gray-800 p-8 rounded-lg shadow-xl text-center max-w-md">
                    <Loader className="w-16 h-16 text-blue-500 mx-auto mb-4 animate-spin" />
                    <h1 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">جاري التحميل...</h1>
                </div>
            }>
                <PaymentSuccessContent />
            </Suspense>
        </div>
    );
}

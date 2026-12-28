'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { executeGraphQL } from '@/lib/graphql';
import CenteredLoader from '@/components/CenteredLoader';
import { FaShieldAlt, FaCreditCard, FaBolt } from 'react-icons/fa';
import { PLANS } from '@/constants/plans';
import { useLanguage } from '@/contexts/LanguageContext';
import SupportAndRefundNotice from '@/components/payments/SupportAndRefundNotice';

const CREATE_FREE_SUBSCRIPTION = `
  mutation CreateFreeSubscription($userId: uuid!, $planId: uuid!, $maxChars: Int!) {
    insert_Voice_Studio_subscriptions_one(object: {
      user_id: $userId,
      plan_id: $planId,
      remaining_chars: $maxChars,
      active: true,
      auto_renew: false
    }) {
      id
    }
  }
`;

const CREDIT_PACK_PRICES: Record<number, number> = {
  500: 75,
  1500: 199,
  5000: 499,
};

interface CheckoutDisplay {
  product: 'studio_plan' | 'studio_credits';
  id: string;
  name: string;
  amountEgp: number;
  credits: number;
  voiceClones: number;
  supportLevel: string;
}

const CheckoutPageContent = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [item, setItem] = useState<CheckoutDisplay | null>(null);
  const [isFetching, setIsFetching] = useState(true);

  const { user, token } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();
  const productParam = searchParams.get('product');
  const creditsParam = searchParams.get('credits');
  const planId = searchParams.get('plan_id') || searchParams.get('plan');
  const cycle = searchParams.get('cycle') === 'yearly' ? 'yearly' : 'monthly';
  const { t, locale } = useLanguage();

  const getTranslation = (path: string) => {
    return path.split('.').reduce((obj: any, key: string) => (obj && obj[key] !== undefined ? obj[key] : path), t);
  };

  useEffect(() => {
    if (productParam === 'studio_credits' || creditsParam) {
      const credits = Math.round(Number(creditsParam || 500));
      if (!Number.isFinite(credits) || credits <= 0) {
        setError('كمية الرصيد المطلوبة غير صالحة.');
        setIsFetching(false);
        return;
      }
      const amountEgp = CREDIT_PACK_PRICES[credits] ?? Math.max(10, Math.round(credits * 0.15));
      setItem({
        product: 'studio_credits',
        id: `credits:${credits}`,
        name: `شحن ${credits.toLocaleString()} رصيد إضافي`,
        amountEgp,
        credits,
        voiceClones: 0,
        supportLevel: 'Muejam Pay',
      });
      setIsFetching(false);
      return;
    }

    if (!planId) {
      setError('لم يتم تحديد أي خطة. يرجى العودة واختيار خطة.');
      setIsFetching(false);
      return;
    }

    const foundPlan = PLANS.find((p) => p.id === planId);
    if (!foundPlan) {
      setError('لم يتم العثور على الخطة.');
      setIsFetching(false);
      return;
    }

    const isYearly = cycle === 'yearly';
    const priceValue = isYearly ? foundPlan.priceYearly.egp : foundPlan.priceMonthly.egp;

    setItem({
      product: 'studio_plan',
      id: foundPlan.id,
      name: getTranslation(foundPlan.nameKey),
      amountEgp: priceValue,
      credits: foundPlan.monthlyCredits,
      voiceClones: foundPlan.voiceClones,
      supportLevel: 'Premium',
    });
    setIsFetching(false);
  }, [planId, cycle, productParam, creditsParam, t]);

  const handleFreeSubscription = async () => {
    if (!user || !item) return;
    setIsLoading(true);
    setError(null);
    try {
      const response = await executeGraphQL({
        query: CREATE_FREE_SUBSCRIPTION,
        variables: {
          userId: user.id,
          planId: 'dead6c08-8596-4be0-a0e0-674e88d0687a',
          maxChars: 999999,
        },
      });
      if (response.errors) {
        throw new Error(response.errors[0].message);
      }
      router.push(`/${locale}/projects`);
    } catch (err: any) {
      setError(err.message);
      setIsLoading(false);
    }
  };

  const handlePayment = async () => {
    if (!user || !token || !item) {
      setError(!user ? 'يجب عليك تسجيل الدخول لإتمام عملية الشراء.' : 'بيانات الطلب لم يتم تحميلها بعد.');
      return;
    }

    if (item.product === 'studio_plan' && item.amountEgp === 0) {
      await handleFreeSubscription();
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/payments/central/initiate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(
          item.product === 'studio_credits'
            ? { product: 'studio_credits', credits_amount: item.credits, locale }
            : { product: 'studio_plan', plan_id: item.id, cycle, locale }
        ),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'فشل في بدء عملية الدفع');
      }

      if (data.redirectUrl) {
        window.location.href = data.redirectUrl;
      } else {
        throw new Error('تعذر الحصول على رابط بوابة الدفع');
      }
    } catch (err: any) {
      setError(err.message);
      setIsLoading(false);
    }
  };

  if (isFetching) {
    return <CenteredLoader message="جاري تحميل تفاصيل الطلب..." />;
  }

  if (error && !item) {
    return <div className="text-red-500 text-center p-8">خطأ: {error}</div>;
  }

  if (!item) {
    return <div className="text-center p-8">لا يمكن تحميل تفاصيل الطلب.</div>;
  }

  return (
    <div className="bg-gray-50 dark:bg-[#020617] min-h-screen py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <h1 className="text-3xl sm:text-4xl font-extrabold text-center text-gray-900 dark:text-white">
          إتمام عملية الشراء عبر Muejam Pay
        </h1>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-lg border border-gray-100 dark:border-zinc-800 p-8 flex flex-col justify-between">
            <div>
              <h2 className="text-2xl font-bold text-gray-800 dark:text-white mb-6">ملخص الطلب</h2>

              <div className="border border-gray-200 dark:border-zinc-800 rounded-xl p-6 mb-6">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-xl font-semibold text-gray-800 dark:text-white">{item.name}</h3>
                  <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
                    {item.amountEgp.toLocaleString()} جنيه
                  </p>
                </div>
                <div className="space-y-3 text-gray-600 dark:text-gray-300 text-sm">
                  <p className="flex justify-between font-medium text-gray-800 dark:text-white bg-indigo-50 dark:bg-indigo-500/10 p-3 rounded-lg border border-indigo-100 dark:border-indigo-500/20">
                    <span>⚡ الرصيد الموحد:</span>
                    <span className="font-extrabold text-indigo-600 dark:text-indigo-400">
                      {item.credits.toLocaleString()} رصيد
                    </span>
                  </p>
                  {item.product === 'studio_plan' && (
                    <>
                      <p>
                        <span className="font-semibold">دورة الفوترة:</span>{' '}
                        {cycle === 'yearly' ? 'سنوي' : 'شهري'}
                      </p>
                      <p>
                        <span className="font-semibold">استنساخ الأصوات:</span>{' '}
                        {item.voiceClones.toLocaleString()}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div>
              <Button
                onClick={handlePayment}
                disabled={isLoading || !user}
                className="w-full text-lg py-4 bg-indigo-600 hover:bg-indigo-700 text-white transition duration-300"
              >
                {isLoading ? 'جاري التحويل إلى Muejam Pay...' : 'المتابعة للدفع عبر Muejam Pay'}
              </Button>
              {!user && (
                <p className="text-amber-600 mt-4 text-center text-sm font-medium">
                  الرجاء تسجيل الدخول للمتابعة.
                </p>
              )}
              {error && <p className="text-red-500 mt-4 text-center text-sm">{error}</p>}
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-lg border border-gray-100 dark:border-zinc-800 p-8 flex flex-col justify-between gap-6">
            <div className="text-center">
              <FaShieldAlt className="text-emerald-500 mx-auto mb-4" size={56} />
              <h3 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">
                بوابة الدفع الموحدة الآمنة
              </h3>
              <p className="text-gray-600 dark:text-gray-400 text-sm leading-relaxed mb-6">
                سيتم تحويلك إلى بوابة <strong>Muejam Pay</strong> الرسمية لإتمام الدفع عبر البطاقات البنكية، المحافظ الإلكترونية، إنستاباي، أو فودافون كاش مع تفعيل فوري بعد التأكيد.
              </p>

              <div className="space-y-3 text-right text-sm text-gray-700 dark:text-gray-300">
                <div className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-zinc-800/60">
                  <FaCreditCard className="text-indigo-500 shrink-0" size={18} />
                  <span>بطاقات بنكية، محافظ إلكترونية، إنستاباي وفودافون كاش</span>
                </div>
                <div className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-zinc-800/60">
                  <FaBolt className="text-amber-500 shrink-0" size={18} />
                  <span>تفعيل تلقائي للباقة والرصيد وإرسال إيصال بالبريد</span>
                </div>
              </div>
            </div>

            <SupportAndRefundNotice locale={locale} />
          </div>
        </div>
      </div>
    </div>
  );
};

const CheckoutPage = () => (
  <Suspense fallback={<CenteredLoader message="جاري تحميل صفحة الدفع..." />}>
    <CheckoutPageContent />
  </Suspense>
);

export default CheckoutPage;

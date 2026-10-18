import type { Metadata } from 'next';
import Link from 'next/link';
import {
  BookOpen,
  ShieldCheck,
  Globe,
  ArrowLeft,
  ArrowRight,
  FileText,
  Video,
  CheckCircle2,
  ExternalLink,
  Mail,
  AlertTriangle,
  Scale,
  CreditCard,
  UserCheck
} from 'lucide-react';

interface TermsPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: TermsPageProps): Promise<Metadata> {
  const { locale } = await params;
  const isAr = locale === 'ar';

  return {
    title: isAr
      ? 'شروط الاستخدام | معجم ستوديو (Muejam Studio)'
      : 'Terms of Service | Muejam Studio',
    description: isAr
      ? 'شروط وأحكام استخدام منصة معجم ستوديو، وحقوق ملكية المحتوى، وشروط التكامل ونشر الفيديوهات على YouTube.'
      : 'Official Terms of Service for Muejam Studio, including user content ownership, acceptable use, and YouTube direct publishing platform terms.',
    robots: { index: true, follow: true },
    alternates: {
      canonical: `https://studio.muejam.com/${locale}/terms`,
      languages: {
        ar: 'https://studio.muejam.com/ar/terms',
        en: 'https://studio.muejam.com/en/terms',
      },
    },
  };
}

export default async function TermsPage({ params }: TermsPageProps) {
  const { locale } = await params;
  const isAr = locale === 'ar';
  const otherLocale = isAr ? 'en' : 'ar';
  const otherLocaleName = isAr ? 'English' : 'العربية';
  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen pt-24 pb-20 bg-background text-foreground font-sans selection:bg-primary/20 selection:text-primary">
      <div className="max-w-4xl mx-auto px-6 relative z-10">
        {/* Glow accent */}
        <div className="absolute top-0 right-1/2 translate-x-1/2 w-full max-w-2xl h-[420px] bg-gradient-to-b from-primary/10 via-primary/5 to-transparent blur-[140px] -z-10 rounded-full pointer-events-none" />

        {/* Top Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-10 pb-6 border-b border-border/40 text-sm">
          <Link
            href={`/${locale}`}
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors group font-medium"
          >
            <BackArrow className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
            <span>{isAr ? 'العودة للرئيسية' : 'Back to Home'}</span>
          </Link>

          <div className="flex items-center gap-3">
            <Link
              href={`/${locale}/privacy`}
              className="px-3.5 py-1.5 rounded-xl border border-border/60 hover:border-primary/40 bg-card/60 hover:bg-card text-muted-foreground hover:text-foreground text-xs font-medium transition-all flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}</span>
            </Link>

            <Link
              href={`/${otherLocale}/terms`}
              className="px-3.5 py-1.5 rounded-xl border border-primary/30 hover:border-primary bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold transition-all flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{otherLocaleName}</span>
            </Link>
          </div>
        </div>

        {/* Header */}
        <div className="mb-14 text-center sm:text-start">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-semibold mb-4">
            <Scale className="w-4 h-4" />
            <span>{isAr ? 'اتفاقية الاستخدام الملزمة' : 'Binding Terms Agreement'}</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-black mb-4 tracking-tight">
            {isAr ? (
              <>
                شروط <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-orange-400">الاستخدام</span>
              </>
            ) : (
              <>
                Terms of <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-orange-400">Service</span>
              </>
            )}
          </h1>
          <p className="text-muted-foreground text-base sm:text-lg leading-relaxed max-w-2xl">
            {isAr
              ? 'تحكم هذه الشروط استخدامك لمنصة معجم ستوديو (Muejam Studio). باستخدامك للخدمة، فإنك توافق على الالتزام الكامل بهذه البنود وسياسة الخصوصية المعتمدة.'
              : 'These Terms of Service govern your access to and use of Muejam Studio. By using our service, you agree to these Terms and our Privacy Policy.'}
          </p>
          <div className="mt-4 text-xs font-mono text-muted-foreground">
            {isAr ? 'تاريخ السريان وآخر تحديث: 18 أكتوبر 2025' : 'Effective Date & Last Updated: October 18, 2025'}
          </div>
        </div>

        {/* Quick Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-12">
          <div className="p-4 rounded-2xl bg-card border border-border/50 text-xs">
            <div className="flex items-center gap-2 font-bold text-foreground mb-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>{isAr ? 'ملكية كاملة لمحتواك' : 'Full Content Ownership'}</span>
            </div>
            <p className="text-muted-foreground leading-normal">
              {isAr ? 'أنت المالك الكامل لكافة الوسائط والفيديوهات التي تنتجها عبر المنصة.' : 'You retain full intellectual property rights to your generated videos.'}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-card border border-border/50 text-xs">
            <div className="flex items-center gap-2 font-bold text-foreground mb-1">
              <Video className="w-4 h-4 text-red-500" />
              <span>{isAr ? 'نشر YouTube بموافقتك' : 'Explicit YouTube Consent'}</span>
            </div>
            <p className="text-muted-foreground leading-normal">
              {isAr ? 'لا يتم أي نشر على قناتك إلا بعد اختيارك الصريح وضغطك على زر النشر.' : 'Direct publishing to YouTube requires explicit user confirmation per video.'}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-card border border-border/50 text-xs">
            <div className="flex items-center gap-2 font-bold text-foreground mb-1">
              <Scale className="w-4 h-4 text-primary" />
              <span>{isAr ? 'الامتثال للقوانين' : 'Platform Compliance'}</span>
            </div>
            <p className="text-muted-foreground leading-normal">
              {isAr ? 'الالتزام بشروط خدمة YouTube وإرشادات المنتدى وقوانين جمهورية مصر العربية.' : 'Compliance with YouTube Terms of Service, Community Guidelines, and applicable laws.'}
            </p>
          </div>
        </div>

        {/* Content Body */}
        <div className="space-y-10 text-muted-foreground leading-relaxed text-sm sm:text-base">

          {/* Section 1 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <BookOpen className="w-5 h-5" />
              </div>
              <span>{isAr ? '1. قبول الشروط والأهلية' : '1. Acceptance of Terms & Eligibility'}</span>
            </h2>
            {isAr ? (
              <div className="space-y-3">
                <p>
                  تنظم هذه الاتفاقية العلاقة القانونية بينك وبين <strong>معجم ستوديو (Muejam Studio / Ghaymah Systems)</strong>.
                </p>
                <p>
                  يجب أن تكون مؤهلاً قانونياً لإبرام العقود الملزمة في بلد إقامتك. يُعد تسجيل حسابك أو استخدام المنصة موافقة صريحة وغير مشروطة على هذه الشروط و<Link href={`/${locale}/privacy`} className="text-primary underline">سياسة الخصوصية</Link>.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p>
                  These Terms of Service constitute a legally binding agreement between you and <strong>Muejam Studio / Ghaymah Systems</strong>.
                </p>
                <p>
                  You must have legal capacity under applicable laws to enter into this agreement. Creating an account or using the Service constitutes full acceptance of these Terms and our <Link href={`/${locale}/privacy`} className="text-primary underline">Privacy Policy</Link>.
                </p>
              </div>
            )}
          </section>

          {/* Section 2: CRITICAL YOUTUBE INTEGRATION TERMS */}
          <section id="youtube-terms" className="p-6 sm:p-8 rounded-3xl bg-card border-2 border-primary/30 shadow-xl scroll-mt-28 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-red-600/10 rounded-full blur-2xl pointer-events-none" />

            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2 rounded-xl bg-red-600/15 border border-red-500/30 text-red-500">
                <Video className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-foreground">
                {isAr
                  ? '2. شروط النشر والتكامل مع YouTube (YouTube Publishing Terms)'
                  : '2. YouTube Direct Publishing & Third-Party Platform Terms'}
              </h2>
            </div>

            {isAr ? (
              <div className="space-y-6 text-foreground/90">
                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    2.1 الموافقة الصريحة وتفويض النشر:
                  </h3>
                  <p>
                    تتيح المنصة للمستخدمين ميزة نشر مقاطع الفيديو مباشرة إلى قنواتهم على YouTube. نؤكد أن هذه الميزة لا تقوم بأي نشر تلقائي؛ بل تتم عملية النشر فقط عندما يقوم المستخدم بربط قناته صراحة واختيار تفاصيل الفيديو (العنوان، الوصف، الوسوم، ومستوى الخصوصية: خاص/غير مدرج/عام) والضغط على زر تأكيد النشر.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    2.2 ملكية المحتوى ومسؤولية المستخدم:
                  </h3>
                  <ul className="list-disc list-inside space-y-2 text-xs sm:text-sm marker:text-primary">
                    <li>
                      <strong>ملكية المحتوى:</strong> يحتفظ المستخدم بكافة حقوق الملكية الفكرية لمقاطع الفيديو والوسائط والمشاريع التي يُنتجها أو ينشرها عبر المنصة.
                    </li>
                    <li>
                      <strong>مسؤولية المحتوى:</strong> يقر المستخدم بأنه المالك القانوني الحصري أو الحاصل على التراخيص والأذونات اللازمة لكافة عناصر الفيديو المرفوع (النصوص، الموسيقى، الصور، الأصوات)، وأنه يتحمل وحده المسؤولية القانونية الكاملة عن أي مطالبات تتعلق بانتهاك حقوق النشر أو العلامات التجارية.
                    </li>
                  </ul>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    2.3 الالتزام بسياسات وإرشادات YouTube و Google:
                  </h3>
                  <p className="text-xs sm:text-sm mb-3">
                    باستخدامك لميزة النشر على YouTube داخل معجم ستوديو، فإنك توافق وتلتزم بشكل صريح بالقواعد والسياسات التالية:
                  </p>
                  <div className="space-y-2.5">
                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60 flex items-center justify-between gap-4">
                      <span className="text-xs sm:text-sm font-medium">شروط خدمة YouTube الرسمية (YouTube Terms of Service)</span>
                      <a
                        href="https://www.youtube.com/t/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <span>مراجعة الشروط</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>

                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60 flex items-center justify-between gap-4">
                      <span className="text-xs sm:text-sm font-medium">إرشادات منتدى YouTube وسياسات المحتوى (Community Guidelines)</span>
                      <a
                        href="https://www.youtube.com/howyoutubeworks/policies/community-guidelines/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <span>مراجعة الإرشادات</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>

                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60 flex items-center justify-between gap-4">
                      <span className="text-xs sm:text-sm font-medium">سياسة خصوصية Google (Google Privacy Policy)</span>
                      <a
                        href="https://policies.google.com/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <span>مراجعة السياسة</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    2.4 إلغاء الربط وإلغاء الأذونات:
                  </h3>
                  <p className="text-xs sm:text-sm">
                    يحق للمستخدم إلغاء ربط قناته على YouTube في أي وقت عبر واجهة الاستوديو، أو عبر صفحة أمان حساب Google الخاصة به (<a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-primary underline">https://myaccount.google.com/permissions</a>). لا يؤدي إلغاء الربط إلى حذف أو تعديل الفيديوهات المنشورة مسبقاً، حيث تبقى تحت الإدارة المباشرة للمستخدم داخل YouTube Studio.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-6 text-foreground/90">
                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    2.1 Explicit User Consent & Authorization:
                  </h3>
                  <p>
                    Muejam Studio provides direct publishing functionality to YouTube. This feature operates exclusively upon explicit user initiation: no video is ever published automatically. You must authorize your channel, set video metadata (title, description, tags, and privacy status: private/unlisted/public), and affirmatively confirm publication.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    2.2 Content Ownership & User Responsibility:
                  </h3>
                  <ul className="list-disc list-inside space-y-2 text-xs sm:text-sm marker:text-primary">
                    <li>
                      <strong>Content Ownership:</strong> You retain complete ownership and intellectual property rights in all media, scripts, and video renders generated or uploaded through Muejam Studio.
                    </li>
                    <li>
                      <strong>User Responsibility & Indemnity:</strong> You warrant that you have all legal rights, licenses, and clearances necessary for all content elements (audio, video, text, images) published via your connected channel. You assume sole legal liability for any copyright infringement or regulatory violations resulting from your uploaded content.
                    </li>
                  </ul>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    2.3 Mandatory Compliance with Platform Terms:
                  </h3>
                  <p className="text-xs sm:text-sm mb-3">
                    By utilizing the YouTube publishing integration within Muejam Studio, you explicitly agree to be bound by:
                  </p>
                  <div className="space-y-2.5">
                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60 flex items-center justify-between gap-4">
                      <span className="text-xs sm:text-sm font-medium">YouTube Terms of Service</span>
                      <a
                        href="https://www.youtube.com/t/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <span>View Terms</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>

                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60 flex items-center justify-between gap-4">
                      <span className="text-xs sm:text-sm font-medium">YouTube Community Guidelines</span>
                      <a
                        href="https://www.youtube.com/howyoutubeworks/policies/community-guidelines/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <span>View Guidelines</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>

                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60 flex items-center justify-between gap-4">
                      <span className="text-xs sm:text-sm font-medium">Google Privacy Policy</span>
                      <a
                        href="https://policies.google.com/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <span>View Policy</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    2.4 Disconnection & Revocation:
                  </h3>
                  <p className="text-xs sm:text-sm">
                    You may disconnect your channel at any time within the Studio or revoke authorization via your Google Account settings (<a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-primary underline">https://myaccount.google.com/permissions</a>). Disconnection does not delete or alter previously uploaded videos on YouTube, which remain entirely under your management in YouTube Studio.
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Section 3 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <span>{isAr ? '3. الاستخدام المقبول والمحظورات' : '3. Acceptable Use Policy'}</span>
            </h2>
            {isAr ? (
              <ul className="list-disc list-inside space-y-2 marker:text-primary">
                <li>يحظر استخدام المنصة لإنتاج أو نشر محتوى يحض على العنف، الإرهاب، الكراهية، أو التمييز.</li>
                <li>يحظر تزييف الهوية، إنتاج مقاطع احتيالية أو مواد مزيفة مقنعة (Deepfakes) للإضرار بالآخرين.</li>
                <li>يحظر محاولة فك تشفير أو عكس هندسة الكود البرمجي للمنصة أو تجاوز حدود الاستهلاك والتحصينات الأمنية.</li>
                <li>يحظر نشر أي محتوى ينتهك حقوق الملكية الفكرية أو براءات الاختراع لأي شخص أو مؤسسة.</li>
              </ul>
            ) : (
              <ul className="list-disc list-inside space-y-2 marker:text-primary">
                <li>Prohibition of generating or publishing content inciting violence, hatred, terror, or unlawful discrimination.</li>
                <li>Prohibition of impersonation, fraudulent synthetic media, or malicious deepfakes intended to deceive or harass.</li>
                <li>Prohibition of attempting to reverse engineer, decompile, or circumvent platform rate limits and security controls.</li>
                <li>Prohibition of publishing materials that infringe third-party copyrights, trademarks, or proprietary rights.</li>
              </ul>
            )}
          </section>

          {/* Section 4 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <CreditCard className="w-5 h-5" />
              </div>
              <span>{isAr ? '4. الاشتراكات والفوترة والاسترداد' : '4. Subscriptions, Billing & Refunds'}</span>
            </h2>
            {isAr ? (
              <div className="space-y-3">
                <p>
                  تتوفر خدمات معجم ستوديو عبر خطط اشتراك دورية (شهرية/سنوية) أو باقات ائتمان. تُدفع الرسوم مقدماً عبر وسائل الدفع المعتمدة.
                </p>
                <p>
                  <strong>سياسة الاسترداد:</strong> يمكن للمستخدم طلب استرداد قيمة الاشتراك خلال 7 أيام من تاريخ الدفع، شريطة ألا يتجاوز استهلاك رصيد توليد الصوت أو تصدير الفيديو 10% من إجمالي الباقة. يُقدم الطلب عبر التواصل مع الدعم الفني على <a href="mailto:support@muejam.com" className="text-primary underline">support@muejam.com</a> مع ذكر رقم الفاتورة.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p>
                  Services are provided on a recurring subscription basis or credit-based tiers. Fees are payable in advance through certified payment gateways.
                </p>
                <p>
                  <strong>Refund Policy:</strong> Refund requests may be submitted within 7 calendar days of purchase, provided that less than 10% of the plan&apos;s audio synthesis or video export quota has been utilized. Submit requests to <a href="mailto:support@muejam.com" className="text-primary underline">support@muejam.com</a> with your invoice number.
                </p>
              </div>
            )}
          </section>

          {/* Section 5 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <Scale className="w-5 h-5" />
              </div>
              <span>{isAr ? '5. القانون الحاكم وحل النزاعات' : '5. Governing Law & Dispute Resolution'}</span>
            </h2>
            {isAr ? (
              <p>
                تخضع هذه الشروط وتُفسر وفقاً لقوانين <strong>جمهورية مصر العربية</strong>. وتختص المحاكم المختصة في جمهورية مصر العربية بنظر أي نزاع ينشأ عن أو يتعلق بهذه الاتفاقية أو استخدام المنصة.
              </p>
            ) : (
              <p>
                These Terms are governed by and construed in accordance with the laws of the <strong>Arab Republic of Egypt</strong>. Any dispute arising out of or related to these Terms or the Platform shall be subject to the competent courts of Egypt.
              </p>
            )}
          </section>

          {/* Section 6 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <Mail className="w-5 h-5" />
              </div>
              <span>{isAr ? '6. الدعم الفني والتواصل' : '6. Support & Contact Information'}</span>
            </h2>
            <div className="p-5 rounded-2xl bg-primary/5 border border-primary/20 space-y-3 text-xs sm:text-sm">
              <p>
                {isAr
                  ? 'لأي استفسارات قانونية، أو للإبلاغ عن انتهاكات، أو للحصول على الدعم الفني، يُرجى التواصل معنا عبر:'
                  : 'For legal inquiries, copyright notices, or customer support, please contact us at:'}
              </p>
              <div className="space-y-2 font-mono">
                <div className="flex items-center gap-3">
                  <span className="bg-primary/20 text-primary px-2 py-0.5 rounded font-bold text-[11px]">EMAIL</span>
                  <a href="mailto:support@muejam.com" className="text-foreground hover:text-primary transition-colors">
                    support@muejam.com
                  </a>
                </div>
                <div className="flex items-center gap-3">
                  <span className="bg-primary/20 text-primary px-2 py-0.5 rounded font-bold text-[11px]">ENTITY</span>
                  <span className="text-foreground">Muejam Studio / Ghaymah Systems</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="bg-primary/20 text-primary px-2 py-0.5 rounded font-bold text-[11px]">LOCATION</span>
                  <span className="text-foreground">{isAr ? 'القاهرة، جمهورية مصر العربية' : 'Cairo, Arab Republic of Egypt'}</span>
                </div>
              </div>
            </div>
          </section>

        </div>
      </div>
    </div>
  );
}

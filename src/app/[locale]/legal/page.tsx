import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Lock,
  DollarSign,
  Users,
  Code,
  Hammer,
  Globe,
  ExternalLink,
  ShieldCheck,
  FileText,
  Server
} from 'lucide-react';

interface LegalPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: LegalPageProps): Promise<Metadata> {
  const { locale } = await params;
  const isAr = locale === 'ar';

  return {
    title: isAr
      ? 'السياسات والشروط القانونية | Muejam Studio'
      : 'Legal Hub & Policies | Muejam Studio',
    description: isAr
      ? 'مركز الوثائق القانونية لمنصة معجم ستوديو: سياسة الخصوصية، شروط الاستخدام، وإفصاح بيانات Google و YouTube API.'
      : 'Legal documents hub for Muejam Studio: Privacy Policy, Terms of Service, and Google API Services User Data Policy disclosures.',
    robots: { index: true, follow: true },
    alternates: {
      canonical: `https://studio.muejam.com/${locale}/legal`,
      languages: {
        ar: 'https://studio.muejam.com/ar/legal',
        en: 'https://studio.muejam.com/en/legal',
      },
    },
  };
}

// Helper component for policy sections
const PolicySection: React.FC<{
  title: string;
  children: React.ReactNode;
  icon: React.ReactNode;
  id?: string;
  directLink?: string;
  directLinkLabel?: string;
}> = ({ title, children, icon, id, directLink, directLinkLabel }) => (
  <section
    id={id}
    className="mb-12 p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-xl scroll-mt-28 transition-all hover:border-primary/20"
  >
    <div className="flex flex-wrap items-center justify-between gap-4 mb-6 pb-4 border-b border-border/50">
      <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-3 text-foreground">
        <div className="p-2 bg-primary/10 rounded-xl text-primary">{icon}</div>
        <span>{title}</span>
      </h2>
      {directLink && (
        <Link
          href={directLink}
          className="px-3 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
        >
          <span>{directLinkLabel || 'View Standalone Page'}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      )}
    </div>
    <div className="space-y-6 text-muted-foreground leading-relaxed text-sm sm:text-base">
      {children}
    </div>
  </section>
);

// Helper component for policy subsections
const PolicySubsection: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <div className="bg-background/50 p-5 sm:p-6 rounded-2xl border border-border/30">
    <h3 className="text-base sm:text-lg font-bold mt-1 mb-3 text-foreground flex items-center gap-2">
      <span className="w-1.5 h-5 bg-primary rounded-full inline-block" />
      <span>{title}</span>
    </h3>
    {children}
  </div>
);

export default async function LegalPage({ params }: LegalPageProps) {
  const { locale } = await params;
  const isAr = locale === 'ar';
  const otherLocale = isAr ? 'en' : 'ar';
  const otherLocaleName = isAr ? 'English' : 'العربية';
  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen pt-24 pb-20 bg-background text-foreground font-sans selection:bg-primary/20 selection:text-primary">
      <div className="max-w-5xl mx-auto px-6 relative z-10">
        <div className="absolute top-0 right-0 w-full h-[500px] bg-gradient-to-l from-primary/5 to-transparent blur-[120px] -z-10 rounded-full pointer-events-none" />

        {/* Top Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-10 pb-6 border-b border-border/40 text-sm">
          <Link
            href={`/${locale}`}
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors group font-medium"
          >
            <BackArrow className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
            <span>{isAr ? 'العودة إلى الرئيسية' : 'Back to Home'}</span>
          </Link>

          <div className="flex items-center gap-3">
            <Link
              href={`/${otherLocale}/legal`}
              className="px-3.5 py-1.5 rounded-xl border border-primary/30 hover:border-primary bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold transition-all flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{otherLocaleName}</span>
            </Link>
          </div>
        </div>

        {/* Title */}
        <div className="mb-12 text-center">
          <h1 className="text-3xl sm:text-5xl font-extrabold mb-4 tracking-tight">
            {isAr ? (
              <>
                السياسات والشروط <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-orange-400">القانونية</span>
              </>
            ) : (
              <>
                Legal Documents & <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-orange-400">Policies</span>
              </>
            )}
          </h1>
          <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto">
            {isAr
              ? 'تاريخ السريان وآخر تحديث: 18 أكتوبر 2025. تصفح الوثائق القانونية المستقلة وسياسات التكامل مع واجهات برمجة التطبيقات أدناه.'
              : 'Effective Date & Last Updated: October 18, 2025. Browse our dedicated standalone policies and third-party API integration terms below.'}
          </p>
        </div>

        {/* Dedicated Standalone Pages Callout Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-14">
          <Link
            href={`/${locale}/privacy`}
            className="p-6 rounded-3xl bg-card border-2 border-primary/20 hover:border-primary/50 shadow-lg transition-all group flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="p-2.5 rounded-2xl bg-primary/10 text-primary group-hover:scale-105 transition-transform">
                  <Lock className="w-6 h-6" />
                </div>
                <span className="text-xs font-bold text-primary px-2.5 py-1 rounded-full bg-primary/10">
                  {isAr ? 'صفحة مخصصة مستقلة' : 'Dedicated Standalone Page'}
                </span>
              </div>
              <h3 className="text-xl font-bold text-foreground mb-2">
                {isAr ? 'سياسة الخصوصية الرسمية' : 'Official Privacy Policy'}
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {isAr
                  ? 'إفصاح شامل حول خصوصية المستخدم، حماية البيانات، نطاقات Google OAuth، تشفير رموز YouTube بـ AES-256-GCM، وإلغاء الربط.'
                  : 'Comprehensive disclosures on user privacy, Google OAuth scopes, YouTube API v3 integration, AES-256-GCM token encryption, and deletion rights.'}
              </p>
            </div>
            <div className="mt-4 pt-4 border-t border-border/40 flex items-center justify-between text-xs font-semibold text-primary">
              <span>{isAr ? 'عرض سياسة الخصوصية' : 'View Privacy Policy'}</span>
              <ExternalLink className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </div>
          </Link>

          <Link
            href={`/${locale}/terms`}
            className="p-6 rounded-3xl bg-card border-2 border-primary/20 hover:border-primary/50 shadow-lg transition-all group flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="p-2.5 rounded-2xl bg-primary/10 text-primary group-hover:scale-105 transition-transform">
                  <BookOpen className="w-6 h-6" />
                </div>
                <span className="text-xs font-bold text-primary px-2.5 py-1 rounded-full bg-primary/10">
                  {isAr ? 'صفحة مخصصة مستقلة' : 'Dedicated Standalone Page'}
                </span>
              </div>
              <h3 className="text-xl font-bold text-foreground mb-2">
                {isAr ? 'شروط الاستخدام الرسمية' : 'Official Terms of Service'}
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {isAr
                  ? 'شروط الترخيص، ملكية المستخدم للمحتوى، شروط النشر على YouTube، الالتزام بسياسات Google، وسياسة الاسترداد.'
                  : 'Platform licensing terms, user content ownership, YouTube publishing terms, mandatory third-party policy compliance, and billing terms.'}
              </p>
            </div>
            <div className="mt-4 pt-4 border-t border-border/40 flex items-center justify-between text-xs font-semibold text-primary">
              <span>{isAr ? 'عرض شروط الاستخدام' : 'View Terms of Service'}</span>
              <ExternalLink className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </div>
          </Link>
        </div>

        {/* --- 1. سياسة الخصوصية --- */}
        <PolicySection
          title={isAr ? '1. سياسة الخصوصية (Privacy Policy)' : '1. Privacy Policy Summary'}
          icon={<Lock className="w-6 h-6" />}
          id="privacy"
          directLink={`/${locale}/privacy`}
          directLinkLabel={isAr ? 'فتح صفحة الخصوصية المستقلة' : 'Open Standalone Privacy Page'}
        >
          {isAr ? (
            <>
              <p>
                نحن في <strong>معجم ستوديو (Muejam Studio)</strong> نحترم خصوصيتك ونلتزم التزاماً كاملاً بحماية معلوماتك الشخصية. تنطبق هذه السياسة على جميع الخدمات والواجهات البرمجية والتطبيقات التي نوفرها عبر موقعنا الإلكتروني (https://studio.muejam.com).
              </p>

              <PolicySubsection title="1.1 جمع البيانات (Data Collection)">
                <ul className="list-disc list-inside space-y-2 marker:text-primary">
                  <li><strong>بيانات الحساب:</strong> الاسم، البريد الإلكتروني، وبيانات الحساب الأساسية.</li>
                  <li><strong>مدخلات ومشاريع المستخدم:</strong> النصوص، التسجيلات الصوتية، الصور، الفيديوهات المرفوعة، والمشاريع المنشأة داخل المحرر.</li>
                  <li><strong>بيانات تقنية:</strong> عنوان IP، نوع المتصفح والجهاز، وسجلات الأداء والأمان.</li>
                  <li><strong>ملفات تعريف الارتباط:</strong> كوكيز الجلسة المشفرة وتفضيلات اللغة والواجهة.</li>
                </ul>
              </PolicySubsection>

              <PolicySubsection title="1.2 سياسة بيانات مستخدمي Google وYouTube (Google API Services User Data Policy)">
                <div className="space-y-4 text-foreground/90">
                  <p className="font-semibold text-primary">
                    إفصاح استخدام خدمات Google و YouTube API:
                  </p>
                  <p>
                    يتيح Muejam Studio للمستخدمين ميزة النشر المباشر لمقاطع الفيديو المنتجة داخل الاستوديو إلى قنواتهم على YouTube عبر واجهات برمجة تطبيقات Google الرسمية (YouTube Data API v3).
                  </p>
                  <ul className="list-disc list-inside space-y-2 marker:text-primary">
                    <li>
                      <strong>نطاقات OAuth المطلوبة:</strong>
                      <ul className="list-circle list-inside ml-6 mt-1 space-y-1 text-sm text-muted-foreground">
                        <li><code>https://www.googleapis.com/auth/youtube.upload</code>: لرفع ونشر الفيديو الذي أنشأه المستخدم فقط بعد موافقته واختياره لعنوان الفيديو وحالة الخصوصية.</li>
                        <li><code>https://www.googleapis.com/auth/youtube.readonly</code>: لقراءة اسم القناة والمعرف والصورة المصغرة لعرضها في واجهة الاستوديو وتأكيد حساب النشر.</li>
                      </ul>
                    </li>
                    <li><strong>أمن وتشفير التوكنات:</strong> يتم تشفير توكنات الوصول والتحديث (OAuth Tokens) على خوادم مساحة معجم باستخدام معيار التشفير <strong>AES-256-GCM</strong>. لا يتم إرسال هذه التوكنات أبداً إلى المتصفح أو أي واجهة أمامية.</li>
                    <li><strong>عدم البيع أو المشاركة:</strong> لا نقوم ببيع أو تأجير أو مشاركة بيانات مستخدمي Google أو YouTube مع أي جهة خارجية أو شبكات إعلانية أو وسطاء بيانات على الإطلاق، ولا نستخدمها لأغراض تدريب نماذج الذكاء الاصطناعي العامة.</li>
                    <li><strong>حذف البيانات وإلغاء الربط:</strong> يمكن للمستخدم إلغاء ربط قناته على YouTube في أي وقت بضغطة زر واحدة داخل إعدادات الاستوديو، مما يؤدي فوراً إلى إلغاء صلاحية التوكنات لدى Google عبر نقطة النهاية الرسمية، كما يمكن للمستخدم إدارة وإلغاء الأذونات مباشرة عبر صفحة أمان Google: <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-primary underline">https://myaccount.google.com/permissions</a>.</li>
                  </ul>

                  <div className="p-4 rounded-xl bg-primary/10 border border-primary/30 mt-4">
                    <p className="font-bold text-sm text-foreground mb-1">
                      Mandatory Google Limited Use Disclosure:
                    </p>
                    <p className="text-sm font-sans italic text-foreground/80">
                      &ldquo;Muejam Studio&apos;s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="text-primary underline font-medium">Google API Services User Data Policy</a>, including the Limited Use requirements.&rdquo;
                    </p>
                  </div>

                  <p className="text-sm text-muted-foreground">
                    باستخدامك لميزة النشر على YouTube داخل معجم ستوديو، فإنك توافق على الالتزام بـ <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="text-primary underline">شروط خدمة YouTube (YouTube Terms of Service)</a> وسياسة الخصوصية الخاصة بـ Google على <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="text-primary underline">https://policies.google.com/privacy</a>.
                  </p>
                </div>
              </PolicySubsection>
            </>
          ) : (
            <>
              <p>
                <strong>Muejam Studio</strong> respects your privacy and is dedicated to protecting your data. This policy applies to all services and endpoints provided at https://studio.muejam.com.
              </p>

              <PolicySubsection title="1.1 Data Collection">
                <ul className="list-disc list-inside space-y-2 marker:text-primary">
                  <li><strong>Account Information:</strong> Name, email address, and authentication identifiers.</li>
                  <li><strong>User Projects & Media:</strong> Text inputs, audio recordings, project timelines, and videos rendered in the editor.</li>
                  <li><strong>Technical Data:</strong> IP address, browser type, and server diagnostic logs.</li>
                  <li><strong>Cookies:</strong> Secure session cookies and language/theme preferences.</li>
                </ul>
              </PolicySubsection>

              <PolicySubsection title="1.2 Google API Services & YouTube API User Data Policy">
                <div className="space-y-4 text-foreground/90">
                  <p>
                    Muejam Studio provides direct video publishing from the studio to user-authorized YouTube channels via the YouTube Data API v3.
                  </p>
                  <ul className="list-disc list-inside space-y-2 marker:text-primary">
                    <li>
                      <strong>OAuth Scopes:</strong>
                      <ul className="list-circle list-inside ml-6 mt-1 space-y-1 text-sm text-muted-foreground">
                        <li><code>https://www.googleapis.com/auth/youtube.upload</code>: Used to upload the video and metadata specified by the user upon explicit action.</li>
                        <li><code>https://www.googleapis.com/auth/youtube.readonly</code>: Used to fetch channel title, ID, and avatar thumbnail for confirmation.</li>
                      </ul>
                    </li>
                    <li><strong>Token Security:</strong> All OAuth tokens are encrypted at rest with <strong>AES-256-GCM</strong> on server-side databases and never sent to client browsers.</li>
                    <li><strong>No Sale & No AI Training:</strong> Google data is never sold, shared with data brokers, or used to train general AI models.</li>
                    <li><strong>Revocation & Disconnect:</strong> Users can disconnect at any time via the Studio or via <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-primary underline">https://myaccount.google.com/permissions</a>.</li>
                  </ul>

                  <div className="p-4 rounded-xl bg-primary/10 border border-primary/30 mt-4">
                    <p className="font-bold text-sm text-foreground mb-1">
                      Mandatory Google Limited Use Disclosure:
                    </p>
                    <p className="text-sm font-sans italic text-foreground/80">
                      &ldquo;Muejam Studio&apos;s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="text-primary underline font-medium">Google API Services User Data Policy</a>, including the Limited Use requirements.&rdquo;
                    </p>
                  </div>

                  <p className="text-sm text-muted-foreground">
                    By using the YouTube publishing feature, you agree to be bound by the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="text-primary underline">YouTube Terms of Service</a> and <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="text-primary underline">Google Privacy Policy</a>.
                  </p>
                </div>
              </PolicySubsection>
            </>
          )}
        </PolicySection>

        {/* --- 2. شروط الاستخدام --- */}
        <PolicySection
          title={isAr ? '2. شروط الاستخدام (Terms of Service)' : '2. Terms of Service Summary'}
          icon={<BookOpen className="w-6 h-6" />}
          id="terms"
          directLink={`/${locale}/terms`}
          directLinkLabel={isAr ? 'فتح صفحة الشروط المستقلة' : 'Open Standalone Terms Page'}
        >
          {isAr ? (
            <>
              <p>
                تنظم هذه الشروط العلاقة التعاقدية بينك وبين <strong>Muejam Studio</strong>. باستخدامك للخدمة، فإنك توافق على الالتزام الكامل بهذه الشروط وسياسة الخصوصية وسياسات الأطراف المعتمدة.
              </p>

              <PolicySubsection title="2.1 شروط النشر والتكامل مع YouTube">
                <div className="space-y-3">
                  <p>عند استخدام أدوات النشر المباشر على YouTube:</p>
                  <ul className="list-disc list-inside space-y-2 marker:text-primary">
                    <li>يقر المستخدم بأنه المالك القانوني أو صاحب الحقوق للمحتوى الذي يتم تصديره ونشره عبر المنصة.</li>
                    <li>يوافق المستخدم صراحة على الامتثال لـ <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="text-primary underline">شروط خدمة YouTube</a> و <a href="https://www.youtube.com/howyoutubeworks/policies/community-guidelines/" target="_blank" rel="noopener noreferrer" className="text-primary underline">إرشادات منتدى YouTube</a>.</li>
                    <li>يتحمل المستخدم وحده المسؤولية الكاملة عن أي محتوى يتم رفعه على قناته وتطابقه مع القوانين وحقوق الملكية الفكرية.</li>
                  </ul>
                </div>
              </PolicySubsection>

              <PolicySubsection title="2.2 سياسة الاسترداد والفوترة">
                <p>
                  يمكن طلب استرداد قيمة الاشتراك خلال 7 أيام من تاريخ الدفع شريطة ألا يتجاوز الاستهلاك الفعلي 10% من الحصة المخصصة.
                </p>
              </PolicySubsection>

              <PolicySubsection title="2.3 القانون والاختصاص">
                <p>تخضع هذه السياسات لقوانين <strong>جمهورية مصر العربية</strong> وتختص المحاكم المختصة فيها بنظر النزاعات.</p>
              </PolicySubsection>
            </>
          ) : (
            <>
              <p>
                These terms govern your use of <strong>Muejam Studio</strong>. By using our service, you agree to these terms, our Privacy Policy, and applicable third-party platform terms.
              </p>

              <PolicySubsection title="2.1 YouTube Integration Terms">
                <div className="space-y-3">
                  <p>When publishing videos to YouTube through our studio:</p>
                  <ul className="list-disc list-inside space-y-2 marker:text-primary">
                    <li>You warrant that you own or have obtained all necessary licenses for the content published.</li>
                    <li>You agree to comply with the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="text-primary underline">YouTube Terms of Service</a> and Community Guidelines.</li>
                    <li>You assume sole responsibility for content uploaded to your connected channel.</li>
                  </ul>
                </div>
              </PolicySubsection>

              <PolicySubsection title="2.2 Billing & Refunds">
                <p>
                  Subscription refunds may be requested within 7 days of payment provided that less than 10% of quota has been utilized.
                </p>
              </PolicySubsection>

              <PolicySubsection title="2.3 Governing Law">
                <p>These terms are governed by the laws of the <strong>Arab Republic of Egypt</strong>.</p>
              </PolicySubsection>
            </>
          )}
        </PolicySection>

        {/* --- Contact Card --- */}
        <div className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 text-xs sm:text-sm">
          <h2 className="text-lg sm:text-xl font-bold text-foreground mb-4 flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <span>{isAr ? 'معلومات الاتصال والاستفسارات' : 'Official Support Contact'}</span>
          </h2>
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
              <span className="text-foreground">{isAr ? 'القاهرة، مصر' : 'Cairo, Egypt'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
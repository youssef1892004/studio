import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Lock,
  ShieldCheck,
  Globe,
  ArrowLeft,
  ArrowRight,
  FileText,
  Key,
  Server,
  Database,
  ExternalLink,
  Mail,
  Trash2,
  RefreshCw,
  EyeOff,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

interface PrivacyPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PrivacyPageProps): Promise<Metadata> {
  const { locale } = await params;
  const isAr = locale === 'ar';

  return {
    title: isAr
      ? 'سياسة الخصوصية | معجم ستوديو (Muejam Studio)'
      : 'Privacy Policy | Muejam Studio',
    description: isAr
      ? 'سياسة الخصوصية الرسمية لمنصة معجم ستوديو وإفصاح استخدام خدمات Google و YouTube API وحماية بيانات المستخدمين.'
      : 'Official Privacy Policy of Muejam Studio, detailing data protection, Google OAuth scopes, YouTube API v3 integration, and AES-256-GCM token encryption.',
    robots: { index: true, follow: true },
    alternates: {
      canonical: `https://studio.muejam.com/${locale}/privacy`,
      languages: {
        ar: 'https://studio.muejam.com/ar/privacy',
        en: 'https://studio.muejam.com/en/privacy',
      },
    },
  };
}

export default async function PrivacyPage({ params }: PrivacyPageProps) {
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
              href={`/${locale}/terms`}
              className="px-3.5 py-1.5 rounded-xl border border-border/60 hover:border-primary/40 bg-card/60 hover:bg-card text-muted-foreground hover:text-foreground text-xs font-medium transition-all flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isAr ? 'شروط الاستخدام' : 'Terms of Service'}</span>
            </Link>

            <Link
              href={`/${otherLocale}/privacy`}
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
            <ShieldCheck className="w-4 h-4" />
            <span>{isAr ? 'وثيقة قانونية رسمية' : 'Official Legal Document'}</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-black mb-4 tracking-tight">
            {isAr ? (
              <>
                سياسة <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-orange-400">الخصوصية</span>
              </>
            ) : (
              <>
                Privacy <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-orange-400">Policy</span>
              </>
            )}
          </h1>
          <p className="text-muted-foreground text-base sm:text-lg leading-relaxed max-w-2xl">
            {isAr
              ? 'توضح هذه السياسة كيفية جمع واستخدام وتأمين معلوماتك الشخصية وبيانات حسابات Google و YouTube عند استخدام منصة معجم ستوديو (https://studio.muejam.com).'
              : 'This Privacy Policy explains how Muejam Studio (https://studio.muejam.com) collects, uses, protects, and discloses your personal information, including Google and YouTube user data.'}
          </p>
          <div className="mt-4 text-xs font-mono text-muted-foreground">
            {isAr ? 'تاريخ السريان وآخر تحديث: 18 أكتوبر 2025' : 'Effective Date & Last Updated: October 18, 2025'}
          </div>
        </div>

        {/* Quick Summary Pill Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-12">
          <div className="p-4 rounded-2xl bg-card border border-border/50 text-xs">
            <div className="flex items-center gap-2 font-bold text-foreground mb-1">
              <Key className="w-4 h-4 text-primary" />
              <span>{isAr ? 'تشفير AES-256-GCM' : 'AES-256-GCM Encryption'}</span>
            </div>
            <p className="text-muted-foreground leading-normal">
              {isAr ? 'تشفير كامل لكافة رموز الاعتماد وOAuth على الخادم فقط.' : 'OAuth tokens are stored encrypted at rest on server-side systems only.'}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-card border border-border/50 text-xs">
            <div className="flex items-center gap-2 font-bold text-foreground mb-1">
              <EyeOff className="w-4 h-4 text-emerald-400" />
              <span>{isAr ? 'لا بيع أو تدريب للذكاء الاصطناعي' : 'No Sale & No AI Training'}</span>
            </div>
            <p className="text-muted-foreground leading-normal">
              {isAr ? 'لا نبيع بيانات Google أو نستخدمها في تدريب نماذج الذكاء الاصطناعي.' : 'Google data is never sold, shared with brokers, or used for generalized AI training.'}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-card border border-border/50 text-xs">
            <div className="flex items-center gap-2 font-bold text-foreground mb-1">
              <RefreshCw className="w-4 h-4 text-orange-400" />
              <span>{isAr ? 'إلغاء الربط بضغطة زر' : 'One-Click Disconnect'}</span>
            </div>
            <p className="text-muted-foreground leading-normal">
              {isAr ? 'يمكنك إلغاء الربط وإلغاء الصلاحيات في أي وقت بضغطة زر.' : 'Revoke tokens at Google and deactivate integration instantly.'}
            </p>
          </div>
        </div>

        {/* Content Body */}
        <div className="space-y-10 text-muted-foreground leading-relaxed text-sm sm:text-base">

          {/* Section 1 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <Lock className="w-5 h-5" />
              </div>
              <span>{isAr ? '1. من نحن ونطاق التطبيق' : '1. Introduction & Scope'}</span>
            </h2>
            {isAr ? (
              <div className="space-y-3">
                <p>
                  نحن في <strong>معجم ستوديو (Muejam Studio)</strong>، والمُشغَّل بواسطة شركة (Ghaymah Systems)، نلتزم التزاماً كاملاً بحماية خصوصيتك وبياناتك الشخصية.
                </p>
                <p>
                  تنطبق هذه السياسة على كافة الخدمات والواجهات البرمجية والتطبيقات المتاحة عبر موقعنا الرسمي{' '}
                  <a href="https://studio.muejam.com" className="text-primary underline">https://studio.muejam.com</a> (المشار إليها لاحقاً بـ &ldquo;المنصة&rdquo; أو &ldquo;الخدمة&rdquo;).
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p>
                  <strong>Muejam Studio</strong> (&ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;), operated by Ghaymah Systems, is dedicated to respecting and protecting the privacy of our users.
                </p>
                <p>
                  This Privacy Policy applies to all services, web applications, and developer interfaces provided at{' '}
                  <a href="https://studio.muejam.com" className="text-primary underline">https://studio.muejam.com</a> (the &ldquo;Platform&rdquo; or &ldquo;Service&rdquo;).
                </p>
              </div>
            )}
          </section>

          {/* Section 2 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <Database className="w-5 h-5" />
              </div>
              <span>{isAr ? '2. البيانات التي نجمعها' : '2. Information We Collect'}</span>
            </h2>
            {isAr ? (
              <ul className="list-disc list-inside space-y-2 marker:text-primary">
                <li><strong>بيانات الحساب الأساسية:</strong> الاسم والبريد الإلكتروني ومعرف المستخدم (UUID) المدار عبر نظام المصادقة الداخلي.</li>
                <li><strong>بيانات المشاريع والوسائط:</strong> النصوص، المقاطع الصوتية، ملفات الفيديو المنشأة أو المرفوعة من قِبل المستخدم داخل محرر الاستوديو لتوليد ومزامنة المحتوى.</li>
                <li><strong>البيانات التقنية التشخيصية:</strong> نوع المتصفح، عنوان IP، سجلات الاستجابة، وسجلات أخطاء معالجة الوسائط (Server Diagnostic Logs) لضمان جودة الأداء والأمان.</li>
                <li><strong>ملفات تعريف الارتباط الضرورية:</strong> كوكيز الجلسة المشفرة وتفضيلات اللغة (ar/en) وتفضيل المظهر (Dark/Light).</li>
              </ul>
            ) : (
              <ul className="list-disc list-inside space-y-2 marker:text-primary">
                <li><strong>Account Information:</strong> Name, email address, and unique user UUID managed by our secure authentication service.</li>
                <li><strong>User Content & Media:</strong> Text inputs, audio recordings, project timelines, and video files created or imported within the studio editor for synthesis and rendering.</li>
                <li><strong>Technical & Diagnostic Data:</strong> Browser user-agent, IP address, request logs, and media processing diagnostics required for service reliability and fraud prevention.</li>
                <li><strong>Essential Cookies:</strong> Secure session identifiers, language selection (ar/en), and theme preferences.</li>
              </ul>
            )}
          </section>

          {/* Section 3: CRITICAL GOOGLE & YOUTUBE API DISCLOSURE */}
          <section id="google-youtube-api" className="p-6 sm:p-8 rounded-3xl bg-card border-2 border-primary/30 shadow-xl scroll-mt-28 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-2xl pointer-events-none" />

            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2 rounded-xl bg-red-600/15 border border-red-500/30 text-red-500">
                <Server className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-foreground">
                {isAr
                  ? '3. إفصاح استخدام خدمات Google و YouTube API'
                  : '3. Google API Services & YouTube API Disclosure'}
              </h2>
            </div>

            {/* Verbatim Mandatory Google Limited Use Statement */}
            <div className="my-6 p-5 rounded-2xl bg-zinc-950/90 border border-primary/40 text-foreground">
              <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-wider mb-2">
                <ShieldCheck className="w-4 h-4" />
                <span>Mandatory Google API Services User Data Policy Disclosure</span>
              </div>
              <p className="text-sm sm:text-base font-serif italic text-zinc-100 leading-relaxed">
                &ldquo;Muejam Studio&apos;s use and transfer to any other app of information received from Google APIs will adhere to the{' '}
                <a
                  href="https://developers.google.com/terms/api-services-user-data-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline font-medium hover:text-primary/80"
                >
                  Google API Services User Data Policy
                </a>
                , including the Limited Use requirements.&rdquo;
              </p>
            </div>

            {isAr ? (
              <div className="space-y-6 text-foreground/90">
                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.1 الغرض من تكامل YouTube:
                  </h3>
                  <p>
                    يتيح Muejam Studio للمستخدمين ميزة اختيارية لنشر مقاطع الفيديو المصدرة مباشرة من الاستوديو إلى قناتهم على YouTube بنقرة واحدة، دون الحاجة لتحميل الملف محلياً ثم إعادة رفعه يدوياً.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.2 نطاقات OAuth الدقيقة والمطلوبة (Scopes):
                  </h3>
                  <p className="mb-3">
                    يطلب تطبيقنا الحد الأدنى الضروري تماماً لتشغيل ميزة النشر فقط، ولا يطلب أي صلاحيات إضافية:
                  </p>
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60">
                      <div className="font-mono text-xs text-primary font-bold break-all">
                        https://www.googleapis.com/auth/youtube.upload
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        <strong>الغرض والوظيفة:</strong> يُمكّن المنصة من رفع مقطع الفيديو المُصدّر وبياناته (العنوان، الوصف، الوسوم، ومستوى الخصوصية: خاص/غير مدرج/عام) إلى قناة المستخدم فقط بعد طلبه الصريح ونقره على زر النشر.
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60">
                      <div className="font-mono text-xs text-primary font-bold break-all">
                        https://www.googleapis.com/auth/youtube.readonly
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        <strong>الغرض والوظيفة:</strong> يُمكّن المنصة من جلب بيانات القناة الأساسية (معرف القناة، اسم القناة، ورابط الصورة الرمزية للقناة) لعرضها داخل واجهة الاستوديو لتمكين المستخدم من التأكد من هوية القناة المستهدفة قبل بدء النشر.
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.3 البيانات التي يتم تخزينها:
                  </h3>
                  <p className="mb-2">
                    عندما يربط المستخدم حسابه بنجاح، يتم تخزين الحقول التالية فقط في جدول مخصص ومحمي في قاعدة البيانات (<code className="text-xs bg-muted px-1.5 py-0.5 rounded">Voice_Studio.youtube_channels</code>):
                  </p>
                  <ul className="list-disc list-inside text-xs sm:text-sm space-y-1.5 marker:text-primary">
                    <li>معرف القناة على YouTube (<code className="text-xs">channel_id</code>).</li>
                    <li>اسم أو عنوان القناة (<code className="text-xs">channel_title</code>).</li>
                    <li>رابط الصورة الرمزية للقناة (<code className="text-xs">thumbnail_url</code>).</li>
                    <li>معرف حساب Google المعرفي (<code className="text-xs">google_account_id</code>).</li>
                    <li>رمز التحديث ورمز الوصول مشفرين بشكل كامل (<code className="text-xs">encrypted_refresh_token</code>, <code className="text-xs">encrypted_access_token</code>).</li>
                    <li>تاريخ انتهاء صلاحية رمز الوصول وحالة تنشيط الاتصال (<code className="text-xs">is_active</code>).</li>
                    <li>سجل عمليات النشر (<code className="text-xs">Voice_Studio.youtube_publish_jobs</code>) لتتبع تقدم الرفع وحالته ومعرف الفيديو الناتج.</li>
                  </ul>
                  <p className="mt-2 text-xs text-muted-foreground">
                    <strong>ما لا نجمعه أو نصل إليه إطلاقاً:</strong> لا نصل إلى بريدك الإلكتروني في Google، أو جهات الاتصال، أو سجل المشاهدة، أو سجل البحث، أو الفيديوهات الخاصة غير المنشأة عبر الاستوديو، أو تعليقات القناة، أو المشتركين، أو البيانات المالية.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.4 أمن وتشفير الرموز (AES-256-GCM):
                  </h3>
                  <p className="text-xs sm:text-sm">
                    يتم تشفير كافة رموز OAuth على مستوى الخادم باستخدام معيار <strong>AES-256-GCM</strong> مع متجهات تهيئة عشوائية (IV) وعلامات مصادقة مدمجة (Auth Tag). مفتاح التشفير محفوظ حصرياً في بيئة الخوادم الداخلية كمتغير بيئة سري، ولا يتم إرسال أي من هذه الرموز للمتصفح، كما أن أذونات واجهة GraphQL تمنع أي مستخدم أو تطبيق أمامي من الاستعلام عنها.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.5 عدم البيع، عدم المشاركة، وعدم تدريب الذكاء الاصطناعي:
                  </h3>
                  <p className="text-xs sm:text-sm">
                    تلتزم Muejam Studio بعدم بيع أو تأجير أو مقايضة بيانات مستخدمي Google و YouTube مع أي أطراف ثالثة أو شبكات إعلانية أو وسطاء بيانات على الإطلاق. كما نؤكد عدم استخدام أي بيانات تم الحصول عليها عبر Google APIs لتدريب نماذج الذكاء الاصطناعي العامة أو التوليدية.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.6 فترات الاحتفاظ بالبيانات وإلغاء الربط وحذف الحساب:
                  </h3>
                  <ul className="list-disc list-inside text-xs sm:text-sm space-y-2 marker:text-primary">
                    <li>
                      <strong>إلغاء الربط (Disconnect):</strong> يمكن للمستخدم إلغاء ربط قناته في أي لحظة عبر زر &ldquo;إلغاء الربط&rdquo; في واجهة الاستوديو. عند النقر، يقوم خادمنا فوراً بمخاطبة نقطة نهاية Google الرسمية لإلغاء الصلاحية (<code className="text-xs">https://oauth2.googleapis.com/revoke</code>)، وإلغاء تنشيط سجل القناة (<code className="text-xs">is_active = false</code>). لا يؤدي إلغاء الربط إلى حذف أو تعديل الفيديوهات المنشورة مسبقاً على YouTube، حيث تظل خاضعة لإدارة المستخدم المستقلة على قناته.
                    </li>
                    <li>
                      <strong>سحب الصلاحيات عبر Google:</strong> يمكن للمستخدم في أي وقت إلغاء وصول تطبيق Muejam Studio مباشرة عبر صفحة أمان حساب Google الخاصة به على الرابط:{' '}
                      <a
                        href="https://myaccount.google.com/permissions"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline inline-flex items-center gap-1"
                      >
                        <span>myaccount.google.com/permissions</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>.
                    </li>
                    <li>
                      <strong>حذف حساب معجم ستوديو:</strong> في حال حذف حساب المستخدم على معجم، يتم تفعيل الحذف التسلسلي المباشر (<code className="text-xs">ON DELETE CASCADE</code>) على قاعدة البيانات لحذف سجلات القناة والرموز وسجلات النشر نهائياً.
                    </li>
                  </ul>
                </div>

                <div className="p-4 rounded-xl bg-background/80 border border-border/80 text-xs text-muted-foreground space-y-2">
                  <p>
                    باستخدامك لميزة النشر على YouTube داخل معجم ستوديو، فإنك توافق على الالتزام بـ:
                  </p>
                  <div className="flex flex-wrap gap-4 pt-1">
                    <a
                      href="https://www.youtube.com/t/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline inline-flex items-center gap-1 font-medium"
                    >
                      <span>شروط خدمة YouTube (YouTube Terms of Service)</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href="https://policies.google.com/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline inline-flex items-center gap-1 font-medium"
                    >
                      <span>سياسة خصوصية Google (Google Privacy Policy)</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-6 text-foreground/90">
                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.1 Purpose of YouTube Integration:
                  </h3>
                  <p>
                    Muejam Studio provides an optional direct-publishing feature enabling users to upload studio-rendered video projects directly to their own YouTube channel in a single step, without requiring manual downloading and re-uploading.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.2 Exact OAuth Scopes Requested:
                  </h3>
                  <p className="mb-3">
                    We adhere strictly to the principle of least privilege, requesting only two essential scopes:
                  </p>
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60">
                      <div className="font-mono text-xs text-primary font-bold break-all">
                        https://www.googleapis.com/auth/youtube.upload
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        <strong>Functionality & Justification:</strong> Allows the platform to upload the user&apos;s exported video file and set user-specified metadata (title, description, tags, privacy status: private/unlisted/public) to the user&apos;s YouTube channel only when the user explicitly clicks &ldquo;Publish&rdquo;.
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-background/70 border border-border/60">
                      <div className="font-mono text-xs text-primary font-bold break-all">
                        https://www.googleapis.com/auth/youtube.readonly
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        <strong>Functionality & Justification:</strong> Allows the platform to retrieve basic channel identity details (channel ID, channel display title, and avatar thumbnail URL) so the user can verify and confirm the destination channel in the studio UI before uploading.
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.3 Information Stored:
                  </h3>
                  <p className="mb-2">
                    Upon successful OAuth authorization, Muejam Studio stores only the following fields in a protected server table (<code className="text-xs bg-muted px-1.5 py-0.5 rounded">Voice_Studio.youtube_channels</code>):
                  </p>
                  <ul className="list-disc list-inside text-xs sm:text-sm space-y-1.5 marker:text-primary">
                    <li>YouTube Channel ID (<code className="text-xs">channel_id</code>).</li>
                    <li>Channel title / display name (<code className="text-xs">channel_title</code>).</li>
                    <li>Channel avatar thumbnail URL (<code className="text-xs">thumbnail_url</code>).</li>
                    <li>Google Account identifier (<code className="text-xs">google_account_id</code>).</li>
                    <li>Encrypted OAuth access and refresh tokens (<code className="text-xs">encrypted_refresh_token</code>, <code className="text-xs">encrypted_access_token</code>).</li>
                    <li>Access token expiration timestamp and integration active flag (<code className="text-xs">is_active</code>).</li>
                    <li>Publishing job history logs (<code className="text-xs">Voice_Studio.youtube_publish_jobs</code>) to provide upload progress, status, and published video IDs.</li>
                  </ul>
                  <p className="mt-2 text-xs text-muted-foreground">
                    <strong>What we do NOT access:</strong> We never request or access your Google email inbox, contacts, YouTube watch/search history, private videos unrelated to studio uploads, channel comments, subscribers&apos; personal details, or financial accounts.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.4 Token Protection & Cryptographic Security:
                  </h3>
                  <p className="text-xs sm:text-sm">
                    All OAuth refresh and access tokens are encrypted at rest using military-grade <strong>AES-256-GCM</strong> with randomized initialization vectors and cryptographic authentication tags. Secret decryption keys are stored strictly in server-side environment variables and are never transmitted to client browsers. Hasura GraphQL permissions explicitly forbid client access to token columns.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.5 No Sale, No Sharing & No AI Training:
                  </h3>
                  <p className="text-xs sm:text-sm">
                    Muejam Studio does not sell, rent, license, or share Google or YouTube user data with any third-party advertisers, brokers, or external entities. Furthermore, data obtained via Google APIs is never utilized to train generalized artificial intelligence or machine learning models.
                  </p>
                </div>

                <div>
                  <h3 className="text-base font-bold text-foreground mb-2 flex items-center gap-2">
                    <span className="w-1.5 h-4 bg-primary rounded-full inline-block" />
                    3.6 Retention, Disconnection & Account Deletion:
                  </h3>
                  <ul className="list-disc list-inside text-xs sm:text-sm space-y-2 marker:text-primary">
                    <li>
                      <strong>One-Click Disconnect:</strong> Users can disconnect their YouTube channel at any time via the Studio interface. The server immediately notifies Google&apos;s revocation endpoint (<code className="text-xs">https://oauth2.googleapis.com/revoke</code>) and deactivates the channel record (<code className="text-xs">is_active = false</code>). Disconnecting does not delete or alter previously published videos on YouTube.
                    </li>
                    <li>
                      <strong>Google Security Permissions:</strong> Users can also revoke Muejam Studio&apos;s access directly from their Google Account settings at:{' '}
                      <a
                        href="https://myaccount.google.com/permissions"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline inline-flex items-center gap-1"
                      >
                        <span>myaccount.google.com/permissions</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>.
                    </li>
                    <li>
                      <strong>Muejam Account Deletion:</strong> If a user deletes their Muejam Studio account, relational database foreign keys (<code className="text-xs">ON DELETE CASCADE</code>) permanently delete all associated channel records, encrypted tokens, and upload job history.
                    </li>
                  </ul>
                </div>

                <div className="p-4 rounded-xl bg-background/80 border border-border/80 text-xs text-muted-foreground space-y-2">
                  <p>
                    By using the YouTube publishing feature in Muejam Studio, you agree to be bound by:
                  </p>
                  <div className="flex flex-wrap gap-4 pt-1">
                    <a
                      href="https://www.youtube.com/t/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline inline-flex items-center gap-1 font-medium"
                    >
                      <span>YouTube Terms of Service</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href="https://policies.google.com/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline inline-flex items-center gap-1 font-medium"
                    >
                      <span>Google Privacy Policy</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Section 4 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <span>{isAr ? '4. مشاركة البيانات مع جهات التشغيل' : '4. Data Sharing & Infrastructure'}</span>
            </h2>
            {isAr ? (
              <div className="space-y-3">
                <p>لا نشارك بياناتك إلا بالقدر الضروري لتشغيل الخدمة الأساسية:</p>
                <ul className="list-disc list-inside space-y-1.5 marker:text-primary">
                  <li><strong>Google / YouTube API:</strong> لنقل ملف الفيديو والبيانات الوصفية التي يطلب المستخدم نشرها على قناته.</li>
                  <li><strong>بنية التخزين السحابي الآمنة:</strong> لتخزين ملفات مشاريع المستخدمين والوسائط الخاصة بهم بشكل مشفر.</li>
                  <li><strong>بوابات الدفع الإلكتروني المعتمدة:</strong> (مثل Paymob) لمعالجة الاشتراكات المالية وفق معايير PCI-DSS دون تخزين بيانات البطاقات لدينا.</li>
                </ul>
              </div>
            ) : (
              <div className="space-y-3">
                <p>We do not share your personal information except as strictly necessary to fulfill your requested actions:</p>
                <ul className="list-disc list-inside space-y-1.5 marker:text-primary">
                  <li><strong>Google / YouTube API:</strong> To transmit the video media and publishing metadata requested by the user.</li>
                  <li><strong>Encrypted Cloud Storage:</strong> To securely store user project assets, audio files, and exported renders.</li>
                  <li><strong>Certified Payment Gateways:</strong> (e.g. Paymob) To process subscription billing compliant with PCI-DSS standards; card numbers are never stored on our servers.</li>
                </ul>
              </div>
            )}
          </section>

          {/* Section 5 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <Trash2 className="w-5 h-5" />
              </div>
              <span>{isAr ? '5. حقوق المستخدم والوصول والحذف' : '5. Your Rights & Data Deletion'}</span>
            </h2>
            {isAr ? (
              <div className="space-y-3">
                <p>
                  لك الحق الكامل في الوصول إلى بياناتك الشخصية المسجلة لدينا، أو طلب تصحيحها، أو تصديرها، أو طلب حذفها نهائياً (الحق في النسيان).
                </p>
                <p>
                  لطلب نسخة من بياناتك أو لطلب حذف حسابك وكافة البيانات المرتبطة به، يُرجى مراسلتنا مباشرة على بريد الخصوصية:{' '}
                  <a href="mailto:support@muejam.com" className="text-primary underline font-medium">support@muejam.com</a>. تتم معالجة كافة الطلبات والرد عليها خلال 48 ساعة عمل.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p>
                  You have the right to access, inspect, export, correct, or request the permanent deletion of your personal data held on Muejam Studio.
                </p>
                <p>
                  To request data access or account deletion, please email our privacy team directly at:{' '}
                  <a href="mailto:support@muejam.com" className="text-primary underline font-medium">support@muejam.com</a>. Requests are acknowledged and processed within 48 business hours.
                </p>
              </div>
            )}
          </section>

          {/* Section 6 */}
          <section className="p-6 sm:p-8 rounded-3xl bg-card border border-border/50 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-4 flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <Mail className="w-5 h-5" />
              </div>
              <span>{isAr ? '6. معلومات الاتصال والاستفسارات' : '6. Contact & Legal Entity'}</span>
            </h2>
            <div className="p-5 rounded-2xl bg-primary/5 border border-primary/20 space-y-3 text-xs sm:text-sm">
              <p>
                {isAr
                  ? 'إذا كانت لديك أي أسئلة أو استفسارات بخصوص سياسة الخصوصية أو معالجة بيانات Google و YouTube، يُرجى التواصل معنا عبر:'
                  : 'If you have questions regarding this Privacy Policy, your rights, or Google API data processing, contact us at:'}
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

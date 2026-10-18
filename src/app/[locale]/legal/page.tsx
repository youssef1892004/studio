import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Lock, DollarSign, Users, Code, Hammer } from 'lucide-react';

export const metadata: Metadata = {
    title: 'السياسات والشروط القانونية | Muejam Studio',
    description: 'سياسة الخصوصية، شروط الاستخدام، وسياسة بيانات مستخدمي Google و YouTube لمنصة معجم ستوديو (Muejam Studio).',
    robots: { index: true, follow: true },
};

// Helper component for policy sections
const PolicySection: React.FC<{ title: string; children: React.ReactNode; icon: React.ReactNode; id?: string }> = ({ title, children, icon, id }) => (
    <section id={id} className="mb-12 p-8 rounded-3xl bg-card border border-border/50 shadow-xl scroll-mt-32 transition-all hover:border-primary/20">
        <h2 className="text-2xl md:text-3xl font-bold mb-6 flex items-center gap-3 text-foreground pb-4 border-b border-border/50">
            <div className="p-2 bg-primary/10 rounded-xl text-primary md:scale-110">{icon}</div>
            {title}
        </h2>
        <div className="space-y-6 text-muted-foreground leading-loose text-lg">
            {children}
        </div>
    </section>
);

// Helper component for policy subsections
const PolicySubsection: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <div className="bg-background/50 p-6 rounded-2xl border border-border/30">
        <h3 className="text-xl font-bold mt-2 mb-4 text-foreground flex items-center gap-2">
            <span className="w-1.5 h-6 bg-primary rounded-full inline-block"></span>
            {title}
        </h3>
        {children}
    </div>
);

export default function LegalPage() {
    return (
        <div className="min-h-screen pt-24 pb-20 bg-background text-foreground font-sans selection:bg-primary/20 selection:text-primary">
            <div className="max-w-5xl mx-auto px-6 relative z-10">

                <div className="absolute top-0 right-0 w-full h-[500px] bg-gradient-to-l from-primary/5 to-transparent blur-[120px] -z-10 rounded-full pointer-events-none"></div>

                <Link
                    href="/"
                    className="inline-flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors mb-10 group"
                >
                    <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
                    العودة إلى الرئيسية
                </Link>

                <div className="mb-16 text-center">
                    <h1 className="text-4xl md:text-6xl font-extrabold mb-6 tracking-tight">
                        السياسات والشروط <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-orange-400">القانونية</span>
                    </h1>
                    <p className="text-xl text-muted-foreground mb-8 max-w-2xl mx-auto">
                        آخر تحديث: 02/10/2025. يرجى مراجعة هذه الوثائق بدقة لضمان حقوقك وفهم التزاماتك عند استخدام منصتنا.
                    </p>
                </div>

                {/* --- 1. سياسة الخصوصية --- */}
                <PolicySection title="سياسة الخصوصية (Privacy Policy)" icon={<Lock className="w-7 h-7" />} id="privacy">
                    <p>نحن في <strong>معجم ستوديو (Muejam Studio)</strong> نحترم خصوصيتك ونلتزم التزاماً كاملاً بحماية معلوماتك الشخصية وبياناتك الحساسة. تنطبق هذه السياسة على جميع الخدمات والواجهات البرمجية والتطبيقات التي نوفرها عبر موقعنا الإلكتروني (https://studio.muejam.com).</p>

                    <PolicySubsection title="1.1 جمع البيانات (Data Collection)">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li><strong>بيانات الحساب:</strong> الاسم، البريد الإلكتروني، بيانات الفوترة والدفع (عند الاشتراك).</li>
                            <li><strong>مدخلات ومشاريع المستخدم:</strong> النصوص، التسجيلات الصوتية، الصور، الفيديوهات المرفوعة، والمشاريع المنشأة داخل المحرر.</li>
                            <li><strong>بيانات تقنية:</strong> عنوان IP، نوع المتصفح والجهاز، سجلات الأداء والأمان (Logs).</li>
                            <li><strong>ملفات تعريف الارتباط (Cookies):</strong> كوكيز الجلسة المشفرة والوظائف الأساسية.</li>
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
                                <li><strong>البيانات التي نطلبها:</strong> نطلب فقط النطاقات الدنيا الضرورية لتشغيل الميزة:
                                    <ul className="list-circle list-inside ml-6 mt-1 space-y-1 text-sm text-muted-foreground">
                                        <li><code>https://www.googleapis.com/auth/youtube.upload</code>: لرفع ونشر الفيديو الذي أنشأه المستخدم فقط بعد موافقته الصريحة واختياره لعنوان الفيديو وحالة الخصوصية.</li>
                                        <li><code>https://www.googleapis.com/auth/youtube.readonly</code>: لقراءة اسم القناة والمعرف والصورة المصغرة لعرضها في واجهة الاستوديو وتأكيد حساب النشر.</li>
                                    </ul>
                                </li>
                                <li><strong>أمن وتشفير التوكنات:</strong> يتم تشفير توكنات الوصول والتحديث (OAuth Tokens) على خوادم مساحة معجم الآمنة باستخدام معيار التشفير العسكري <strong>AES-256-GCM</strong>. لا يتم إرسال هذه التوكنات أبداً إلى المتصفح أو أي واجهة أمامية.</li>
                                <li><strong>عدم البيع أو المشاركة:</strong> لا نقوم ببيع أو تأجير أو مشاركة بيانات مستخدمي Google أو YouTube مع أي جهة خارجية أو شبكات إعلانية أو وسطاء بيانات على الإطلاق، ولا نستخدمها لأغراض تدريب نماذج الذكاء الاصطناعي العامة.</li>
                                <li><strong>حذف البيانات وإلغاء الربط:</strong> يمكن للمستخدم إلغاء ربط قناته على YouTube في أي وقت بضغطة زر واحدة داخل إعدادات التصدير في الاستوديو، مما يؤدي فوراً إلى حذف وإتلاف كافة التوكنات المشفرة من خوادم وقواعد بيانات معجم نهائياً. كما يمكن للمستخدم إدارة وإلغاء الأذونات مباشرة عبر صفحة أمان Google: <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-primary underline">https://myaccount.google.com/permissions</a>.</li>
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

                    <PolicySubsection title="1.3 استخدام البيانات (Data Usage)">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>تشغيل الخدمة ومعالجة الصوت والفيديو ومزامنة الجدول الزمني للوسائط.</li>
                            <li>حفظ مشاريع المستخدمين وتمكينهم من التعديل والتصدير بجودة فائقة.</li>
                            <li>توفير الحماية الأمنية ومنع الهجمات الإلكترونية وعمليات الاحتيال.</li>
                            <li>التواصل الفني والإشعارات الإدارية الخاصة بالحساب وتنبيهات المعالجة.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="1.4 مشاركة البيانات (Data Sharing)">
                        <p>لا نبيع بيانات المستخدمين أو نؤجرها لأي طرف ثالث. قد نشارك أجزاء من البيانات المعالجة فقط مع:</p>
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>مزودي خدمات الدفع المعتمدين والمشفرين (مثل Paymob) لمعالجة الاشتراكات.</li>
                            <li>بنية التخزين السحابي الآمنة (Wasabi / AWS S3) لتخزين وسائط المستخدمين الخاصة.</li>
                            <li>منصة Google / YouTube API عند طلب المستخدم لنشر الفيديو الخاص به على قناته.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="1.5 الاحتفاظ والأمن (Retention & Security)">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>نحتفظ ببيانات المشاريع فقط أثناء نشاط حسابك وللفترة اللازمة لتقديم الخدمة، ويحق لك حذف أي مشروع أو حساب نهائياً.</li>
                            <li>نطبق معايير أمان مشددة: اتصالات مشفرة بـ TLS 1.3، وتشفير التوكنات بـ AES-256-GCM، وحظر ثغرات SSRF والـ IDOR.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="1.6 حقوق المستخدمين (User Rights)">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>الحق في الوصول إلى بياناتك، تصحيحها، أو طلب حذفها بالكامل (Right to be Forgotten).</li>
                            <li>الحق في تصدير وسائطك ومشاريعك وسحب أي موافقة ممنوحة مسبقاً في أي وقت.</li>
                            <li>لأي طلبات تتعلق بالبيانات، يمكن التواصل مباشرة عبر: <a href="mailto:support@muejam.com" className="text-primary underline">support@muejam.com</a>.</li>
                        </ul>
                    </PolicySubsection>
                </PolicySection>

                {/* --- 2. شروط الاستخدام --- */}
                <PolicySection title="شروط الاستخدام (Terms of Service)" icon={<BookOpen className="w-7 h-7" />} id="terms">
                    <p>تنظم هذه الشروط العلاقة التعاقدية بينك وبين <strong>Muejam Studio</strong>. باستخدامك للخدمة، فإنك توافق على الالتزام الكامل بهذه الشروط وسياسة الخصوصية وسياسات الأطراف المعتمدة.</p>

                    <PolicySubsection title="2.1 الأهلية واستخدام الخدمة">
                        <p>يجب أن تكون مؤهلاً قانونياً لإبرام العقود. تمنح المنصة للمستخدم ترخيصاً استخدامياً غير حصري لإنشاء وتعديل وتصدير المحتوى المرئي والصوتي.</p>
                    </PolicySubsection>

                    <PolicySubsection title="2.2 شروط النشر والتكامل مع المنصات الخارجية (YouTube)">
                        <div className="space-y-3">
                            <p>عند استخدام أدوات النشر الآلي على YouTube:</p>
                            <ul className="list-disc list-inside space-y-2 marker:text-primary">
                                <li>يقر المستخدم بأنه المالك القانوني أو صاحب الحقوق للمحتوى الذي يتم تصديره ونشره عبر المنصة.</li>
                                <li>يوافق المستخدم صراحة على الامتثال لـ <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="text-primary underline">شروط خدمة YouTube</a> و <a href="https://www.youtube.com/howyoutubeworks/policies/community-guidelines/" target="_blank" rel="noopener noreferrer" className="text-primary underline">إرشادات منتدى YouTube (Community Guidelines)</a>.</li>
                                <li>يتحمل المستخدم وحده المسؤولية الكاملة عن أي محتوى يتم رفعه على قناته وتطابقه مع القوانين وحقوق الملكية الفكرية.</li>
                            </ul>
                        </div>
                    </PolicySubsection>

                    <PolicySubsection title="2.3 القيود والاستخدام المحظور">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>يحظر استخدام المنصة لإنتاج أو نشر محتوى مخالف للقانون، أو ينتهك حقوق الملكية الفكرية، أو يحض على العنف والكراهية.</li>
                            <li>يحظر محاولة فك تشفير أو عكس هندسة الكود البرمجي للمنصة أو التحايل على حدود الاستهلاك ونظام المصادقة.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="2.4 الإنهاء والتعديل">
                        <p>يحق لـ Muejam Studio تعليق أو إنهاء وصول أي مستخدم ينتهك هذه الشروط أو إرشادات الاستخدام المقبول بشكل جسيم.</p>
                    </PolicySubsection>
                </PolicySection>

                {/* --- 3. سياسة الملكية الفكرية --- */}
                <PolicySection title="سياسة الملكية الفكرية" icon={<Code className="w-7 h-7" />}>
                    <PolicySubsection title="3.1 ملكية المنصة">
                        <p>جميع الحقوق المتعلقة بالبرمجيات، النماذج، الخوارزميات، الكود المصدري والشعارات محفوظة لـ Muejam Studio أو المرخصين لها.</p>
                    </PolicySubsection>

                    <PolicySubsection title="3.2 حقوق المستخدم في المدخلات والمخرجات">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>تبقى نصوصك وملفاتك الخاصة مملوكة لك، وتمنح الشركة ترخيصاً لتقديم الخدمة.</li>
                            <li>المخرجات الصوتية مرخصة للاستخدام بناءً على الخطة المتفق عليها.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="3.3 إخطار الانتهاك وإزالة المحتوى">
                        <p>في حال تلقي إخطار قانوني (مثل DMCA) بانتهاك حقوق، سنراجع الإخطار وقد نزيل المحتوى أو نقيد الوصول وفق الإجراءات القانونية السارية.</p>
                    </PolicySubsection>
                </PolicySection>

                {/* --- 4. سياسة الاستخدام المقبول --- */}
                <PolicySection title="سياسة الاستخدام المقبول" icon={<Hammer className="w-7 h-7" />}>
                    <PolicySubsection title="4.1 ممارسات محظورة">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>استخدام الخدمة لتوليد أو نشر محتوى يحض على العنف أو الإرهاب أو الكراهية.</li>
                            <li>انتحال هوية أشخاص حقيقيين أو شخصيات عامة بدون موافقة.</li>
                            <li>إنشاء أو توزيع مواد مزيفة (deepfakes) بقصد الاحتيال.</li>
                            <li>استغلال المنصة في عمليات احتيال مالي.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="4.2 المراقبة والإجراءات التصحيحية">
                        <p>نطبق نظم مراقبة آلية لاكتشاف إساءة الاستخدام مع اتخاذ الإجراءات اللازمة مثل إغلاق الحساب.</p>
                    </PolicySubsection>
                </PolicySection>

                {/* --- 5. سياسة الدفع واسترداد الأموال --- */}
                <PolicySection title="سياسة الدفع واسترداد الأموال" icon={<DollarSign className="w-7 h-7" />}>
                    <PolicySubsection title="5.1 الفوترة والرسوم">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>تقدم الخدمات عبر خطط اشتراك شهرية / سنوية أو نموذج ائتماني باستهلاك.</li>
                            <li>تحتسب الضرائب المحلية بحسب موقع الفوترة.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="5.2 سياسة الاسترداد">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>يمكن طلب استرداد خلال 7 أيام من الدفع إذا لم يتجاوز استهلاك الخدمة 10%.</li>
                            <li>في حال الخلل التقني من جانبنا، قد نمنح استرداداً كلياً أو جزئياً.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="5.3 آليات إعادة الأموال">
                        <p>طلبات الاسترداد تقدم عبر دعم العملاء مع إرفاق رقم الفاتورة وتفاصيل المشكلة.</p>
                    </PolicySubsection>
                </PolicySection>

                {/* --- 6. ما بعد البيع والدعم --- */}
                <PolicySection title="الدعم وما بعد البيع" icon={<Users className="w-7 h-7" />}>
                    <PolicySubsection title="6.1 الدعم الفني">
                        <ul className="list-disc list-inside space-y-2 marker:text-primary">
                            <li>قنوات الدعم: نظام تذاكر، بريد إلكتروني، ودعم SLA للمؤسسات.</li>
                            <li>الرد الأولي خلال 24-48 ساعة عمل.</li>
                        </ul>
                    </PolicySubsection>

                    <PolicySubsection title="6.2 الشكاوى">
                        <p>على العميل تقديم شكوى مكتوبة خلال 7 أيام من وقوع المشكلة، وسنلتزم بالرد خلال 15 يوم عمل.</p>
                    </PolicySubsection>
                </PolicySection>

                {/* --- 8. القانون والاختصاص --- */}
                <PolicySection title="القانون والاختصاص" icon={<BookOpen className="w-7 h-7" />}>
                    <p>تخضع هذه السياسات لقوانين <strong>جمهورية مصر العربية</strong>. في حال النزاع تختص محاكم <strong>العريش</strong>.</p>
                </PolicySection>

                {/* --- 9. معلومات الاتصال --- */}
                <PolicySection title="معلومات الاتصال" icon={<Users className="w-7 h-7" />}>
                    <div className="bg-primary/5 p-6 rounded-2xl border border-primary/20">
                        <p className="mb-4 text-lg">للاستفسارات أو الشكاوى، نحن هنا للمساعدة:</p>
                        <ul className="list-none space-y-3">
                            <li className="flex items-center gap-3">
                                <span className="bg-primary/20 p-1.5 rounded-lg text-primary text-xs font-bold">EMAIL</span>
                                <a href="mailto:support@muejam.com" className="text-foreground hover:text-primary transition-colors font-mono">support@muejam.com</a>
                            </li>
                            <li className="flex items-center gap-3">
                                <span className="bg-primary/20 p-1.5 rounded-lg text-primary text-xs font-bold">DPO</span>
                                <span className="text-muted-foreground">ghaymah.systems</span>
                            </li>
                            <li className="flex items-center gap-3">
                                <span className="bg-primary/20 p-1.5 rounded-lg text-primary text-xs font-bold">LOC</span>
                                <span className="text-muted-foreground">القاهرة، مصر</span>
                            </li>
                        </ul>
                    </div>
                </PolicySection>
            </div>
        </div>
    );
}
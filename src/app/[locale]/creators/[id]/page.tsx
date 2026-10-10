

import React, { use } from 'react'
import Image from "next/image"
import Link from "next/link"
import { FaArrowLeft, FaArrowRight, FaCircleCheck } from 'react-icons/fa6'
import { notFound } from 'next/navigation'

interface DetailContent {
    id: string;
    title: { en: string; ar: string };
    description: { en: string; ar: string };
    image: string;
    features: { en: string; ar: string }[];
    benefits: {
        title: { en: string; ar: string };
        desc: { en: string; ar: string };
    }[];
}

const DETAILS_DATA: Record<string, DetailContent> = {
    'transcript': {
        id: 'transcript',
        title: { en: 'Auto Subtitles & Transcriptions', ar: 'تفريغ صوتي وترجمة تلقائية' },
        description: { 
            en: 'Generate highly accurate subtitles in seconds. Our AI-driven engine understands context, dialects, and technical jargon to give you perfect transcriptions every time. Boost your video engagement significantly by adding subtitles.', 
            ar: 'أنشئ ترجمات دقيقة في ثوانٍ. محرك الذكاء الاصطناعي لدينا يفهم السياق واللهجات والمصطلحات التقنية ليمنحك تفريغاً مثالياً في كل مرة. قم بزيادة التفاعل مع فيديوهاتك عن طريق إضافة الترجمة تلقائياً.' 
        },
        image: '/content_creator/card-4.png',
        features: [
            { en: 'Support for over 30+ languages and dialects', ar: 'دعم لأكثر من 30 لغة ولهجة' },
            { en: 'Auto-sync timing with precise millisecond accuracy', ar: 'مزامنة تلقائية للوقت بدقة أجزاء من الثانية' },
            { en: 'Export as SRT, VTT, or burn directly into the video', ar: 'تصدير بصيغة SRT أو VTT أو دمجها مباشرة في الفيديو' },
            { en: 'Customizable subtitle styles (fonts, colors, backgrounds)', ar: 'أنماط ترجمة قابلة للتخصيص (الخطوط، الألوان، الخلفيات)' }
        ],
        benefits: [
            {
                title: { en: 'Save Hours of Work', ar: 'توفير ساعات من العمل' },
                desc: { en: 'No more manual typing. Let AI do the heavy lifting for you.', ar: 'لا مزيد من الكتابة اليدوية. دع الذكاء الاصطناعي يقوم بالعمل الشاق.' }
            },
            {
                title: { en: 'Increase Accessibility', ar: 'زيادة الوصول للمشاهدين' },
                desc: { en: 'Reach wider audiences including those watching on mute.', ar: 'الوصول إلى جمهور أوسع بما في ذلك أولئك الذين يشاهدون بدون صوت.' }
            }
        ]
    },
    'workflow': {
        id: 'workflow',
        title: { en: 'Streamlined Editing Workflow', ar: 'مساحة عمل متطورة للمونتاج' },
        description: { 
            en: 'Experience a seamless video editing timeline designed for speed. Cut, crop, merge, and add transitions effortlessly. Our cloud-based timeline editor is built to handle heavy 4K videos right from your browser.', 
            ar: 'استمتع بشريط زمني لتحرير الفيديو مصمم للسرعة. قم بقص الفيديو، دمجه، وإضافة المؤثرات الانتقالية بسهولة. محررنا السحابي مصمم للتعامل مع الفيديوهات بدقة 4K مباشرة من متصفحك.' 
        },
        image: '/content_creator/card-3.png',
        features: [
            { en: 'Multi-track timeline for audio and video', ar: 'شريط زمني متعدد المسارات للصوت والفيديو' },
            { en: 'Drag and drop media library', ar: 'مكتبة وسائط تعتمد على السحب والإفلات' },
            { en: 'Real-time preview without rendering', ar: 'معاينة فورية بدون الحاجة إلى الريندر' },
            { en: 'Cloud auto-save and seamless collaboration', ar: 'حفظ سحابي تلقائي وتعاون سلس' }
        ],
        benefits: [
            {
                title: { en: 'Edit Anywhere', ar: 'قم بالمونتاج من أي مكان' },
                desc: { en: 'No powerful PC required. Everything runs smoothly on our cloud servers.', ar: 'لا يلزم جهاز كمبيوتر قوي. كل شيء يعمل بسلاسة على خوادمنا السحابية.' }
            },
            {
                title: { en: 'Professional Tools', ar: 'أدوات احترافية' },
                desc: { en: 'Access color grading, keyframing, and advanced audio mixing.', ar: 'تعديل الألوان، إضافة الإطارات الرئيسية (Keyframing)، ومزج الصوت المتقدم.' }
            }
        ]
    },
    'tts': {
        id: 'tts',
        title: { en: 'Ultra-Realistic Text to Speech', ar: 'تحويل النص إلى كلام بواقعية مذهلة' },
        description: { 
            en: 'Give your videos a professional voiceover in seconds. Choose from hundreds of AI voices that sound exactly like real humans. Perfect for faceless channels, audiobooks, and marketing materials.', 
            ar: 'أضف تعليقاً صوتياً احترافياً لفيديوهاتك في ثوانٍ. اختر من بين مئات أصوات الذكاء الاصطناعي التي تبدو مثل البشر الحقيقيين. مثالي للقنوات بدون وجه والكتب الصوتية والمواد التسويقية.' 
        },
        image: '/content_creator/card-1.png',
        features: [
            { en: 'High-fidelity natural human voices', ar: 'أصوات بشرية طبيعية عالية الدقة' },
            { en: 'Control over emotions, pitch, and speed', ar: 'تحكم في المشاعر والنبرة والسرعة' },
            { en: 'Support for correct Arabic diacritics (Tashkeel)', ar: 'دعم التشكيل العربي الصحيح لنطق سليم' },
            { en: 'Instant preview and regeneration', ar: 'معاينة فورية وإعادة التوليد بضغطة' }
        ],
        benefits: [
            {
                title: { en: 'Cost-Effective', ar: 'توفير التكاليف' },
                desc: { en: 'Skip expensive voice actors and studio bookings.', ar: 'تخطى تكاليف الممثلين الصوتيين واستديوهات التسجيل.' }
            },
            {
                title: { en: 'Fast Turnaround', ar: 'إنجاز سريع' },
                desc: { en: 'Generate hours of high-quality audio in just a few minutes.', ar: 'توليد ساعات من الصوت عالي الجودة في دقائق معدودة.' }
            }
        ]
    },
    'clone': {
        id: 'clone',
        title: { en: 'Instant Voice Cloning', ar: 'استنساخ الأصوات الفوري' },
        description: { 
            en: 'Create a digital clone of your own voice with just 60 seconds of audio. Generate new content, fix mistakes in recordings, or dub your videos into other languages while keeping your unique voice signature.', 
            ar: 'أنشئ نسخة رقمية من صوتك باستخدام 60 ثانية فقط من التسجيل. قم بإنشاء محتوى جديد أو تصحيح الأخطاء في التسجيلات أو دبلجة الفيديوهات إلى لغات أخرى مع الحفاظ على بصمتك الصوتية الفريدة.' 
        },
        image: '/content_creator/card-2.png',
        features: [
            { en: 'Requires only 1 minute of clear audio', ar: 'يتطلب دقيقة واحدة فقط من الصوت النقي' },
            { en: '100% secure and private voice models', ar: 'نماذج صوتية آمنة وخاصة بنسبة 100٪' },
            { en: 'Cross-lingual voice cloning capability', ar: 'إمكانية استنساخ الصوت بلغات متعددة' },
            { en: 'Incredible accuracy and emotion matching', ar: 'دقة لا تصدق ومطابقة الانفعالات' }
        ],
        benefits: [
            {
                title: { en: 'Scale Your Content', ar: 'ضاعف محتواك' },
                desc: { en: 'Create videos without needing to record your voice every time.', ar: 'قم بإنشاء الفيديوهات دون الحاجة لتسجيل صوتك في كل مرة.' }
            },
            {
                title: { en: 'Global Reach', ar: 'وصول عالمي' },
                desc: { en: 'Speak perfectly in languages you don’t even know.', ar: 'تحدث بطلاقة بلغات لا تعرفها حتى.' }
            }
        ]
    },
    'ai-chat': {
        id: 'ai-chat',
        title: { en: 'AI Assistant & Automation', ar: 'المساعد الذكي والأتمتة' },
        description: { 
            en: 'Brainstorm ideas, write video scripts, and generate image assets right inside your editing dashboard. Our AI assistant is fine-tuned to help content creators work 10x faster.', 
            ar: 'قم بابتكار الأفكار، وكتابة سكربت الفيديو، وإنشاء الصور داخل لوحة المونتاج الخاصة بك. المساعد الذكي لدينا مصمم خصيصاً لمساعدة صناع المحتوى على العمل بشكل أسرع بعشر مرات.' 
        },
        image: '/content_creator/card-5.png',
        features: [
            { en: 'Context-aware script generation', ar: 'كتابة سكربتات بوعي كامل بالسياق' },
            { en: 'AI Image generation for B-roll and thumbnails', ar: 'توليد صور بالذكاء الاصطناعي للصور المصغرة' },
            { en: 'Title and description optimization for YouTube', ar: 'تحسين العناوين والوصف لمنصة يوتيوب' },
            { en: 'Seamless integration with your timeline', ar: 'تكامل سلس مع الشريط الزمني' }
        ],
        benefits: [
            {
                title: { en: 'Overcome Writer’s Block', ar: 'تجاوز عقبة الكتابة' },
                desc: { en: 'Never stare at a blank page again. Get inspired instantly.', ar: 'لن تحدق في صفحة بيضاء مجدداً. احصل على الإلهام فوراً.' }
            },
            {
                title: { en: 'All-in-One Hub', ar: 'مركز شامل' },
                desc: { en: 'No need to switch between ChatGPT, Midjourney, and your editor.', ar: 'لا حاجة للتنقل بين الأدوات المختلفة، كل شيء في مكان واحد.' }
            }
        ]
    }
};

import { Metadata } from 'next';

export async function generateMetadata({ params }: { params: Promise<{ locale: string, id: string }> }): Promise<Metadata> {
    const { locale, id } = await params;
    const isArabic = locale === 'ar';
    const data = DETAILS_DATA[id];

    if (!data) {
        return {
            title: 'Not Found | Muejam Studio',
        };
    }

    return {
        title: `${isArabic ? data.title.ar : data.title.en} | Muejam Studio`,
        description: isArabic ? data.description.ar : data.description.en,
        alternates: {
            canonical: `https://studio.muejam.com/${locale}/creators/${id}`,
            languages: {
                en: `https://studio.muejam.com/en/creators/${id}`,
                ar: `https://studio.muejam.com/ar/creators/${id}`,
            },
        },
    };
}

export default function CreatorDetailPage({ params }: { params: Promise<{ locale: string, id: string }> }) {
    // Unwrap params using React.use()
    const { locale, id } = use(params);

    const isArabic = locale === 'ar';
    const data = DETAILS_DATA[id];

    if (!data) {
        notFound();
    }

    const title = isArabic ? data.title.ar : data.title.en;
    const desc = isArabic ? data.description.ar : data.description.en;
    
    return (
        <div className="landing-page relative min-h-screen bg-background text-white overflow-hidden pb-20">
            {/* Ambient Background */}
            <div className="pointer-events-none absolute top-[10%] left-[50%] -translate-x-1/2 h-[600px] w-[800px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(247,166,0,0.08)_0%,transparent_70%)] blur-3xl" />
            
            <div className="max-w-6xl mx-auto px-6 pt-24 md:pt-32">
                {/* Back Link */}
                <Link 
                    href={`/${locale}`}
                    className={`inline-flex items-center gap-2 text-white/60 hover:text-white transition-colors mb-12
                    ${isArabic ? 'flex-row-reverse' : ''}`}
                >
                    {isArabic ? <FaArrowRight size={14} /> : <FaArrowLeft size={14} />}
                    <span className="text-sm font-medium">{isArabic ? 'العودة للصفحة الرئيسية' : 'Back to Home'}</span>
                </Link>

                {/* Hero Section */}
                <div className={`flex flex-col lg:flex-row gap-16 items-center mb-24 ${isArabic ? 'lg:flex-row-reverse text-right' : 'text-left'}`}>
                    <div className="flex-1">
                        <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold mb-6 leading-tight">
                            {title}
                        </h1>
                        <p className="text-lg md:text-xl text-white/70 leading-relaxed mb-8">
                            {desc}
                        </p>
                        <Link
                            href="/register"
                            className="inline-block bg-yellow-500 text-gray-900 hover:bg-yellow-400 font-bold px-10 py-4 rounded-xl transition-colors duration-200 text-lg shadow-[0_0_20px_rgba(247,166,0,0.3)] hover:shadow-[0_0_30px_rgba(247,166,0,0.5)]"
                        >
                            {isArabic ? 'ابدأ الاستخدام مجاناً' : 'Start for Free'}
                        </Link>
                    </div>

                    <div className="flex-1 relative">
                        <div className="relative h-[350px] md:h-[450px] w-full rounded-3xl overflow-hidden border border-white/20 shadow-2xl bg-[#4E5B66]/20 backdrop-blur-sm p-4">
                            <div className="relative w-full h-full rounded-2xl overflow-hidden">
                                <Image 
                                    src={data.image} 
                                    alt={title} 
                                    fill 
                                    className="object-cover"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                {/* Features & Benefits */}
                <div className={`grid md:grid-cols-2 gap-12 mt-20 ${isArabic ? 'text-right' : 'text-left'}`}>
                    
                    {/* Features List */}
                    <div className="bg-[#4E5B66]/10 border border-white/10 rounded-3xl p-10 backdrop-blur-md">
                        <h3 className="text-2xl font-semibold mb-8 text-yellow-500">
                            {isArabic ? 'أهم المميزات' : 'Key Features'}
                        </h3>
                        <ul className="space-y-6">
                            {data.features.map((feature, idx) => (
                                <li key={idx} className={`flex items-start gap-4 ${isArabic ? 'flex-row-reverse' : ''}`}>
                                    <FaCircleCheck className="text-yellow-500 mt-1 flex-shrink-0" size={20} />
                                    <span className="text-white/80 text-lg">
                                        {isArabic ? feature.ar : feature.en}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* Benefits Grid */}
                    <div className="space-y-6">
                        {data.benefits.map((benefit, idx) => (
                            <div key={idx} className="bg-[#4E5B66]/10 border border-white/10 rounded-3xl p-8 backdrop-blur-md hover:bg-[#4E5B66]/20 transition-colors">
                                <h4 className="text-xl font-bold mb-3">
                                    {isArabic ? benefit.title.ar : benefit.title.en}
                                </h4>
                                <p className="text-white/70 leading-relaxed">
                                    {isArabic ? benefit.desc.ar : benefit.desc.en}
                                </p>
                            </div>
                        ))}
                    </div>

                </div>
            </div>
        </div>
    )
}

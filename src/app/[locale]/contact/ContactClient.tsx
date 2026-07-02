"use client";
import Link from 'next/link';
import { ArrowLeft, Mail, Phone, MapPin, Clock, MessageSquare } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

export default function ContactClient() {
    const { t, locale } = useLanguage();
    return (
        <div className="min-h-screen pt-24 pb-20 bg-background text-foreground font-sans">
            <div className="max-w-4xl mx-auto px-6 relative z-10">

                {/* Background blobs */}
                <div className="absolute top-0 right-0 w-1/2 h-[500px] bg-primary/5 blur-[120px] -z-10 rounded-full pointer-events-none" />
                <div className="absolute bottom-0 left-0 w-1/2 h-[500px] bg-blue-500/5 blur-[120px] -z-10 rounded-full pointer-events-none" />

                {/* Back link */}
                <Link
                    href="/"
                    className="inline-flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors mb-10 group"
                >
                    <ArrowLeft className={`w-4 h-4  transition-transform ${locale === 'ar' ? 'rotate-180' : ''}`} />
                    {t.contact.backHome}
                </Link>

                {/* Header */}
                <div className="text-center mb-16">
                    <h1 className="text-4xl md:text-6xl font-extrabold mb-6 tracking-tight">
                        {t.contact.titlePart1} <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-blue-400">{t.contact.titlePart2}</span>
                    </h1>
                    <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
                        {t.contact.description}
                    </p>
                </div>

                {/* Contact Cards */}
                <div className="grid md:grid-cols-2 gap-6 mb-10">

                    {/* Email Card */}
                    <a
                        href="mailto:support@muejam.com"
                        className="group p-8 rounded-3xl bg-card border border-border/50 hover:border-primary/40 hover:shadow-lg hover:shadow-primary/10 transition-all duration-300 flex flex-col items-start gap-4"
                    >
                        <div className="w-14 h-14 bg-primary/10 rounded-2xl flex items-center justify-center text-primary group-hover:scale-110 transition-transform">
                            <Mail className="w-7 h-7" />
                        </div>
                        <div>
                            <h3 className="text-xl font-bold mb-1">{t.contact.emailTitle}</h3>
                            <p className="text-muted-foreground text-sm mb-3">{t.contact.emailDesc}</p>
                            <span className="text-primary font-mono text-lg font-bold group-hover:underline">
                                support@muejam.com
                            </span>
                        </div>
                    </a>

                    {/* Phone Card */}
                    <a
                        href="tel:+201555222467"
                        className="group p-8 rounded-3xl bg-card border border-border/50 hover:border-green-500/40 hover:shadow-lg hover:shadow-green-500/10 transition-all duration-300 flex flex-col items-start gap-4"
                    >
                        <div className="w-14 h-14 bg-green-500/10 rounded-2xl flex items-center justify-center text-green-500 group-hover:scale-110 transition-transform">
                            <Phone className="w-7 h-7" />
                        </div>
                        <div>
                            <h3 className="text-xl font-bold mb-1">{t.contact.phoneTitle}</h3>
                            <p className="text-muted-foreground text-sm mb-3">{t.contact.phoneDesc}</p>
                            <span className="text-green-500 font-mono text-lg font-bold group-hover:underline" dir="ltr">
                                +201555222467
                            </span>
                        </div>
                    </a>
                </div>

                {/* Info Strip */}
                <div className="grid md:grid-cols-3 gap-4">

                    <div className="p-5 rounded-2xl bg-card border border-border/40 flex items-center gap-4">
                        <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400 shrink-0">
                            <Clock className="w-5 h-5" />
                        </div>
                        <div>
                            <p className="font-semibold text-sm">{t.contact.workingHours}</p>
                            <p className="text-muted-foreground text-xs mt-0.5">{t.contact.workingHoursValue}</p>
                        </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-card border border-border/40 flex items-center gap-4">
                        <div className="w-10 h-10 bg-orange-500/10 rounded-xl flex items-center justify-center text-orange-400 shrink-0">
                            <MessageSquare className="w-5 h-5" />
                        </div>
                        <div>
                            <p className="font-semibold text-sm">{t.contact.responseTime}</p>
                            <p className="text-muted-foreground text-xs mt-0.5">{t.contact.responseTimeValue}</p>
                        </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-card border border-border/40 flex items-center gap-4">
                        <div className="w-10 h-10 bg-green-500/10 rounded-xl flex items-center justify-center text-green-400 shrink-0">
                            <MapPin className="w-5 h-5" />
                        </div>
                        <div>
                            <p className="font-semibold text-sm">{t.contact.location}</p>
                            <p className="text-muted-foreground text-xs mt-0.5">{t.contact.locationValue}</p>
                        </div>
                    </div>
                </div>

                {/* Contact Form */}
                <div className="mt-12 p-8 rounded-3xl bg-card border border-border/50">
                    <h3 className="text-2xl font-bold mb-6 text-center">{t.contact.titlePart1} {t.contact.titlePart2}</h3>
                    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); /* Add form handling logic here */ }}>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <label htmlFor="name" className="text-sm font-medium">{locale === 'ar' ? 'الاسم' : 'Name'}</label>
                                <input type="text" id="name" className="w-full px-4 py-3 rounded-xl bg-background border border-border focus:outline-none focus:ring-2 focus:ring-primary/50 transition-shadow" placeholder={locale === 'ar' ? 'اسمك الكريم' : 'Your Name'} required />
                            </div>
                            <div className="space-y-2">
                                <label htmlFor="email" className="text-sm font-medium">{locale === 'ar' ? 'البريد الإلكتروني' : 'Email'}</label>
                                <input type="email" id="email" className="w-full px-4 py-3 rounded-xl bg-background border border-border focus:outline-none focus:ring-2 focus:ring-primary/50 transition-shadow" placeholder={locale === 'ar' ? 'بريدك الإلكتروني' : 'Your Email'} required />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="message" className="text-sm font-medium">{locale === 'ar' ? 'الرسالة' : 'Message'}</label>
                            <textarea id="message" rows={4} className="w-full px-4 py-3 rounded-xl bg-background border border-border focus:outline-none focus:ring-2 focus:ring-primary/50 transition-shadow" placeholder={locale === 'ar' ? 'كيف يمكننا مساعدتك؟' : 'How can we help you?'} required></textarea>
                        </div>
                        <button type="submit" className="w-full py-4 bg-primary text-primary-foreground font-bold rounded-xl hover:bg-primary/90 transition-colors">
                            {locale === 'ar' ? 'إرسال الرسالة' : 'Send Message'}
                        </button>
                    </form>
                </div>

            </div>
        </div>
    );
}

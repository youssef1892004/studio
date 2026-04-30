import StudioPageClient from '@/components/studio/StudioPageClient';
import { Smartphone } from 'lucide-react';
import Link from 'next/link';

export default function StudioProjectPage() {
    return (
        <>
            {/* Desktop View */}
            <div className="hidden lg:block h-screen w-screen overflow-hidden">
                <StudioPageClient />
            </div>

            {/* Mobile Block View */}
            <div className="flex lg:hidden flex-col items-center justify-center h-screen w-screen bg-[#0F172A] p-6 text-center" dir="rtl">
                <div className="w-20 h-20 bg-blue-500/10 text-blue-400 rounded-full flex items-center justify-center mb-6">
                    <Smartphone className="w-10 h-10" />
                </div>
                <h1 className="text-2xl font-bold text-white mb-4">نسخة الهاتف تحت الإنشاء 🚧</h1>
                <p className="text-gray-400 leading-relaxed mb-8 max-w-sm">
                    الاستوديو يحتوي على أدوات متقدمة تتطلب شاشة كبيرة! يُرجى الاستمرار من جهاز كمبيوتر (Desktop/Laptop) للحصول على تجربة تحرير مثالية.
                </p>
                <Link 
                    href="/projects" 
                    className="bg-yellow-500 text-gray-900 px-6 py-3 rounded-full font-bold hover:bg-yellow-400 transition-colors"
                >
                    العودة للوحة التحكم
                </Link>
            </div>
        </>
    );
}
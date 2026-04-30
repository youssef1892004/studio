'use client';

import React, { useState, useEffect } from 'react';
import { ShieldCheck, X } from 'lucide-react';

export default function CookieConsent() {
    const [show, setShow] = useState(false);

    useEffect(() => {
        // Check if user already accepted
        const accepted = localStorage.getItem('cookie_consent');
        if (!accepted) {
            // Delay showing to allow animation effect
            const timer = setTimeout(() => setShow(true), 1000);
            return () => clearTimeout(timer);
        }
    }, []);

    const handleAccept = () => {
        localStorage.setItem('cookie_consent', 'true');
        setShow(false);
    };

    if (!show) return null;

    return (
        <div className="fixed bottom-0 left-0 right-0 z-50 p-4 md:p-6 animate-in slide-in-from-bottom duration-700 fade-in">
            <div className="max-w-2xl mx-auto bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-gray-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-6 flex flex-col md:flex-row items-center gap-4 md:gap-8">

                {/* Icon */}
                <div className="hidden md:flex flex-shrink-0 bg-blue-50 dark:bg-blue-900/20 w-12 h-12 rounded-full items-center justify-center text-blue-500">
                    <ShieldCheck size={24} />
                </div>

                {/* Content */}
                <div className="flex-1 text-center md:text-right">
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">
                        نحن نستخدم ملفات تعريف الارتباط
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                        لتحسين تجربتك، نستخدم الكوكيز لتذكر جلسة دخولك وإعداداتك المفضلة.
                        باستمرارك، أنت توافق على سياساتنا.
                    </p>
                </div>

                {/* Buttons */}
                <div className="flex items-center gap-3 w-full md:w-auto">
                    <button
                        onClick={handleAccept}
                        className="flex-1 md:flex-none px-6 py-2.5 bg-[#082D47] hover:bg-[#062033] text-white text-sm font-bold rounded-xl transition-colors min-w-[100px]"
                    >
                        موافقة
                    </button>

                    <button
                        onClick={() => setShow(false)}
                        className="md:hidden p-2 text-gray-500"
                    >
                        <X size={20} />
                    </button>
                </div>

            </div>
        </div>
    );
}

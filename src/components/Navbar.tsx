"use client";
import React from 'react'
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { FaBars, FaXmark, FaGlobe } from "react-icons/fa6";
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { FaUserCircle } from 'react-icons/fa';

const Navbar = () => {
    const [isOpen, setIsOpen] = useState(false);
    const { user } = useAuth();
    const pathname = usePathname();
    const router = useRouter();
    const { t, locale } = useLanguage();

    const switchLanguage = () => {
        const nextLocale = locale === 'ar' ? 'en' : 'ar';
        const segments = pathname.split('/');
        // ensure segments[1] is the locale since path is /ar/...
        if (segments[1] === 'ar' || segments[1] === 'en') {
            segments[1] = nextLocale;
            router.push(segments.join('/'));
            router.refresh();
        } else {
            router.push(`/${nextLocale}${pathname}`);
            router.refresh();
        }
    };

    const navItems = [
        { label: t.nav?.projects || "Projects", href: `/${locale}/projects` },
        { label: t.nav?.pricing || "Pricing", href: `/${locale}/pricing` },
        { label: t.nav?.contact || "Contact", href: `/${locale}/contact` },
    ];

    return (
        <nav className="w-full py-4 px-6 md:px-12 lg:px-20" dir="ltr">
            <div className="max-w-7xl mx-auto flex items-center justify-between">
                {/* Logo */}
                <Link href={`/${locale}`} className="flex items-center gap-2">
                <Image src="/logo.svg" alt="Logo" width={20} height={20} />
                <span className="font-semibold text-lg text-white">Muejam</span>
                </Link>

                {/* Desktop Navigation */}
                <div className="hidden md:flex items-center gap-32">
                {navItems.map((item) => (
                    <Link
                    key={item.href}
                    href={item.href}
                    className="text-gray-300 hover:text-white text-md font-medium transition-colors"
                    >
                    {item.label}
                    </Link>
                ))}
                </div>

                {/* CTA Button */}
                <div className="hidden md:flex items-center gap-6">
                
                <button 
                    onClick={switchLanguage}
                    className="flex items-center gap-2 text-gray-300 hover:text-white font-medium text-sm transition-colors mr-2"
                >
                    <FaGlobe />
                    <span>{locale === 'ar' ? 'English' : 'عربي'}</span>
                </button>

                {user ? (
                    <div className="flex items-center justify-between gap-8">
                    <Link
                        href={`/${locale}/projects`}
                        className="inline-flex border border-yellow-700 bg-yellow-500 text-gray-800 px-6 py-2 rounded-lg text-sm font-medium hover:bg-yellow-400 transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border"
                    >
                        {t.nav?.myProjects || "My Projects"}
                    </Link>
                    <Link 
                        href={`/${locale}/profile`} 
                        className="inline-flex items-center justify-center border border-white px-6 py-2 rounded-lg text-sm font-medium transition-colors hover:shadow-xl duration-300 gap-2 text-white hover:bg-white/5"
                    >
                        {t.nav.profile}
                    </Link>
                    </div>
                ) : (
                    <div className="flex items-center justify-between gap-8">
                    <Link
                        href={`/${locale}/register`}
                        className="inline-flex border border-yellow-700 bg-yellow-500 text-gray-800 px-6 py-2 rounded-lg text-sm font-medium hover:bg-yellow-400 transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border"
                    >
                        {t.nav.signup}
                    </Link>
                    <Link href={`/${locale}/login`} className="inline-flex border border-white px-6 py-2 rounded-lg text-sm font-medium transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border">
                        {t.nav?.login || "Login"}
                    </Link>
                    </div>
                )}
                </div>

                {/* Mobile Menu Button */}
                <button
                type="button"
                className="md:hidden text-white"
                onClick={() => setIsOpen((v) => !v)}
                aria-expanded={isOpen}
                aria-controls="mobile-menu"
                aria-label={isOpen ? "Close menu" : "Open menu"}
                >
                {isOpen ? <FaXmark size={24} /> : <FaBars size={24} />}
                </button>
            </div>

            {/* Mobile Menu */}
            {isOpen && (
                <div
                id="mobile-menu"
                className="md:hidden mt-4 pb-4 border-t border-gray-800 pt-4"
                >
                <div className="flex flex-col gap-4">
                    <button 
                        onClick={switchLanguage}
                        className="flex items-center gap-2 text-gray-300 hover:text-white font-medium text-sm transition-colors w-fit"
                    >
                        <FaGlobe />
                        <span>{locale === 'ar' ? 'English' : 'عربي'}</span>
                    </button>

                    {navItems.map((item) => (
                    <Link
                        key={item.href}
                        href={item.href}
                        className="text-gray-300 hover:text-white text-sm font-medium transition-colors"
                        onClick={() => setIsOpen(false)}
                    >
                        {item.label}
                    </Link>
                    ))}

                    {user ? (
                    <div className="flex flex-col justify-between gap-4 mt-2">
                    <Link
                        href={`/${locale}/projects`}
                        className="w-fit inline-flex border border-yellow-700 bg-yellow-500 text-gray-800 px-4 py-2 rounded-lg text-sm font-medium hover:bg-yellow-400 transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border"
                        onClick={() => setIsOpen(false)}
                    >
                        {t.nav?.myProjects || "My Projects"}
                    </Link>
                    <Link 
                        href={`/${locale}/profile`} 
                        className="w-fit inline-flex items-center border border-white px-6 py-2 rounded-lg text-sm font-medium transition-colors hover:shadow-xl duration-300 gap-2 text-white hover:bg-white/5"
                    >
                        {t.nav.profile}
                    </Link>
                    </div>
                    ) : (
                    <div className="flex flex-col justify-between gap-4 mt-2">
                    <Link
                        href={`/${locale}/register`}
                        className="w-fit inline-flex border border-yellow-700 bg-yellow-500 text-gray-800 px-4 py-2 rounded-lg text-sm font-medium hover:bg-yellow-400 transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border"
                        onClick={() => setIsOpen(false)}
                    >
                        {t.nav.signup}
                    </Link>
                    <Link href={`/${locale}/login`} className="w-fit inline-flex border border-white px-6 py-2 rounded-lg text-sm font-medium transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border">
                        {t.nav?.login || "Login"}
                    </Link>
                    </div>
                    )}
                </div>
                </div>
            )}
        </nav>
    );
}

export default Navbar
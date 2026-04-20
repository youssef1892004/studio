"use client";
import React from 'react'
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { FaBars, FaXmark, FaGlobe } from "react-icons/fa6";
import { FaUserCircle } from 'react-icons/fa';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';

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
        <nav className="w-full py-4 px-6 md:px-12 lg:px-20 text-white z-50 relative">
            <div className="max-w-7xl mx-auto flex items-center justify-between">
                {/* Logo */}
                <Link href={`/${locale}`} className="flex items-center gap-2">
                    <Image src="/logos/ms-logo-orange.png" alt="Logo" width={28} height={28} />
                    <span className="font-bold text-xl text-white">Muejam</span>
                    <span className="px-2 py-0.5 rounded shadow-[0_0_10px_rgba(234,179,8,0.2)] bg-yellow-500/10 text-yellow-500 text-[10px] font-black border border-yellow-500/30 uppercase tracking-widest mt-0.5">Beta</span>
                </Link>

                {/* Desktop Navigation */}
                <div className="hidden md:flex items-center xl:gap-24 lg:gap-14 gap-8">
                    {navItems.map((item) => (
                        <Link
                            key={item.href}
                            href={item.href}
                            className="text-gray-300 hover:text-white text-[15px] font-semibold transition-all hover:drop-shadow-[0_0_8px_rgba(255,255,255,0.4)]"
                        >
                            {item.label}
                        </Link>
                    ))}
                </div>

                {/* Right Side Options */}
                <div className="hidden md:flex items-center gap-4 lg:gap-8">
                    <button 
                        onClick={switchLanguage}
                        className="flex items-center gap-2 text-gray-300 hover:text-white font-bold text-sm bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-xl border border-white/10 transition-all active:scale-95"
                    >
                        <FaGlobe className="text-primary" />
                        <span>{locale === 'ar' ? 'English' : 'عربي'}</span>
                    </button>

                    {user ? (
                        <div className="flex items-center gap-6">
                            <Link
                                href={`/${locale}/projects`}
                                className="inline-flex bg-gradient-to-r from-yellow-600 to-yellow-500 text-gray-900 px-6 py-2.5 rounded-full text-sm font-black hover:-translate-y-0.5 hover:shadow-[0_0_20px_rgba(234,179,8,0.4)] transition-all"
                            >
                                {t.nav?.myProjects || "My Projects"}
                            </Link>
                            <Link href={`/${locale}/profile`} className="relative group">
                                {user.avatarUrl ? (
                                    <img src={user.avatarUrl} alt="Avatar" className="w-[42px] h-[42px] rounded-full object-cover border-2 border-primary/50 group-hover:border-primary transition-colors duration-300 shadow-md" />
                                ) : (
                                    <div className="w-[42px] h-[42px] rounded-full bg-gradient-to-b from-blue-500/20 to-primary/20 border border-primary/30 flex items-center justify-center text-primary group-hover:bg-primary/20 transition-all">
                                        <FaUserCircle size={24} />
                                    </div>
                                )}
                            </Link>
                        </div>
                    ) : (
                        <div className="flex items-center gap-4">
                            <Link
                                href={`/${locale}/register`}
                                className="inline-flex border border-yellow-700/50 bg-gradient-to-r from-yellow-600 to-yellow-500 text-gray-900 px-6 py-2.5 rounded-xl text-sm font-black hover:-translate-y-0.5 hover:shadow-[0_0_20px_rgba(234,179,8,0.4)] transition-all"
                            >
                                Sign Up
                            </Link>
                            <Link 
                                href={`/${locale}/login`} 
                                className="inline-flex border border-white/20 bg-white/5 px-6 py-2.5 rounded-xl text-sm font-bold text-white hover:bg-white/10 hover:border-white/40 transition-all"
                            >
                                {t.nav?.login || "Login"}
                            </Link>
                        </div>
                    )}
                </div>

                {/* Mobile Menu Button */}
                <button
                    type="button"
                    className="md:hidden text-white p-2"
                    onClick={() => setIsOpen((v) => !v)}
                >
                    {isOpen ? <FaXmark size={26} /> : <FaBars size={26} />}
                </button>
            </div>

            {/* Mobile Menu */}
            {isOpen && (
                <div className="md:hidden absolute top-[100%] left-0 w-full bg-[#0a0f18] border-b border-white/10 shadow-2xl pb-6 pt-4 px-6 z-50 flex flex-col gap-6 animate-in slide-in-from-top-4 duration-300">
                    <button 
                        onClick={switchLanguage}
                        className="w-fit flex items-center gap-2 text-gray-300 font-bold bg-white/5 border border-white/10 px-4 py-2 rounded-xl"
                    >
                        <FaGlobe className="text-primary" />
                        <span>{locale === 'ar' ? 'Switch to English' : 'تغيير للعربية'}</span>
                    </button>

                    <div className="flex flex-col gap-2">
                        {navItems.map((item) => (
                            <Link
                                key={item.href}
                                href={item.href}
                                className="text-gray-300 font-bold p-3 bg-white/5 rounded-xl active:bg-white/10 transition-colors"
                                onClick={() => setIsOpen(false)}
                            >
                                {item.label}
                            </Link>
                        ))}
                    </div>

                    <div className="w-full h-px bg-white/5" />

                    {user ? (
                        <div className="flex items-center justify-between">
                            <Link
                                href={`/${locale}/projects`}
                                className="bg-yellow-500 text-gray-900 px-6 py-3 rounded-xl font-black text-center w-full shadow-[0_0_15px_rgba(234,179,8,0.3)]"
                                onClick={() => setIsOpen(false)}
                            >
                                {t.nav?.myProjects || "My Projects"}
                            </Link>
                            <Link href={`/${locale}/profile`} onClick={() => setIsOpen(false)} className="ml-4 shrink-0">
                                {user.avatarUrl ? (
                                    <img src={user.avatarUrl} alt="Avatar" className="w-[46px] h-[46px] rounded-full object-cover border-2 border-primary/50" />
                                ) : (
                                    <FaUserCircle size={46} className="text-primary/70" />
                                )}
                            </Link>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3">
                            <Link
                                href={`/${locale}/register`}
                                className="bg-yellow-500 text-gray-900 px-6 py-3 rounded-xl font-black text-center"
                                onClick={() => setIsOpen(false)}
                            >
                                Sign Up
                            </Link>
                            <Link 
                                href={`/${locale}/login`} 
                                className="bg-white/5 border border-white/20 text-white px-6 py-3 rounded-xl font-bold text-center"
                                onClick={() => setIsOpen(false)}
                            >
                                {t.nav?.login || "Login"}
                            </Link>
                        </div>
                    )}
                </div>
            )}
        </nav>
    );
}

export default Navbar
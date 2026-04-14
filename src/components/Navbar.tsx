"use client";
import React from 'react'
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { FaBars, FaXmark } from "react-icons/fa6";
import { useAuth } from '@/contexts/AuthContext';
import { FaUserCircle } from 'react-icons/fa';

const navItems = [
    { label: "Projects", href: "/projects" },
    { label: "Pricing", href: "/pricing" },
    { label: "Contact", href: "/contact" },
];

const Navbar = () => {
    const [isOpen, setIsOpen] = useState(false);
    const { user } = useAuth();

    return (
        <nav className="w-full py-4 px-6 md:px-12 lg:px-20">
            <div className="max-w-7xl mx-auto flex items-center justify-between">
                {/* Logo */}
                <Link href="/" className="flex items-center gap-2">
                <Image src="/logo.svg" alt="Logo" width={20} height={20} />
                <span className="font-semibold text-lg text-white">Muejam</span>
                <span className="px-2 py-0.5 rounded shadow-sm bg-yellow-500/10 text-yellow-500 text-[10px] font-bold border border-yellow-500/20 uppercase tracking-widest mt-0.5">Beta</span>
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
                <div className="hidden md:block">
                {user ? (
                    <div className="flex items-center justify-between gap-8">
                    <Link
                    href="/projects"
                    className="inline-flex bg-yellow-500 text-gray-800 px-5 py-2 rounded-full text-sm font-semibold hover:bg-yellow-400 transition-colors"
                    >
                    My Projects
                    </Link>
                    <Link href="/profile" className="">
                        {user.avatarUrl ? (
                            <img src={user.avatarUrl} alt="Avatar" className="w-[35px] h-[35px] rounded-full object-cover border border-white/20 hover:border-white transition-colors duration-300" />
                        ) : (
                            <FaUserCircle size={35}  className='text-[#4c7a9b] rounded-full bg-slate-100 hover:text-[#568cb3] hover:bg-white transition-colors duration-300'/>
                        )}
                    </Link>
                    </div>
                ) : (
                    <div className="flex items-center justify-between gap-8">
                    <Link
                        href="/register"
                        className="inline-flex border border-yellow-700 bg-yellow-500 text-gray-800 px-6 py-2 rounded-lg text-sm font-medium hover:bg-yellow-400 transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border"
                    >
                        Sign Up
                    </Link>
                    <Link href="/login" className="inline-flex border border-white px-6 py-2 rounded-lg text-sm font-medium transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border">
                        Login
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
                    <div className="flex items-center justify-between gap-8">
                    <Link
                        href="/projects"
                        className="inline-flex bg-yellow-500 text-gray-800 px-5 py-2 rounded-full text-sm font-semibold hover:bg-yellow-400 transition-colors w-fit"
                        onClick={() => setIsOpen(false)}
                    >
                        My Projects
                    </Link>
                    <Link href="/profile" className="">
                        {user.avatarUrl ? (
                            <img src={user.avatarUrl} alt="Avatar" className="w-[35px] h-[35px] rounded-full object-cover border border-white/20 hover:border-white transition-colors duration-300" />
                        ) : (
                            <FaUserCircle size={35}  className='text-[#4c7a9b] rounded-full bg-slate-100 hover:text-[#568cb3] hover:bg-white transition-colors duration-300'/>
                        )}
                    </Link>
                    </div>
                    ) : (
                    <div className="flex flex-col justify-between gap-4">
                    <Link
                        href="/register"
                        className="w-fit inline-flex border border-yellow-700 bg-yellow-500 text-gray-800 px-4 py-2 rounded-lg text-sm font-medium hover:bg-yellow-400 transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border"
                        onClick={() => setIsOpen(false)}
                    >
                        Sign Up
                    </Link>
                    <Link href="/login" className="w-fit inline-flex border border-white px-6 py-2 rounded-lg text-sm font-medium transition-colors hover:shadow-xl duration-300 gap-2 focus:bg-yellow-500 focus:text-gray-800 focus:border-yellow-500 focus:border">
                        Login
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
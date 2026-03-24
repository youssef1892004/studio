import React from 'react'
import Image from "next/image";
import Link from "next/link";
import { FaTwitter, FaInstagram, FaYoutube, FaLinkedin } from "react-icons/fa";

const footerLinks: Record<string, { label: string; href: string }[]> = {
Product: [
{ label: "Features", href: "/features" },
{ label: "Pricing", href: "/pricing" },
{ label: "Changelog", href: "/changelog" },
{ label: "Docs", href: "/docs" },
],
Company: [
{ label: "About", href: "/about" },
{ label: "Blog", href: "/blog" },
{ label: "Contact", href: "/contact" },
{ label: "Legal", href: "/legal" },
],
Resources: [
{ label: "Documentation", href: "/docs" },
{ label: "Help Center", href: "/contact" },
{ label: "Voice Cloning", href: "/products/voice-cloning" },
{ label: "Text to Speech", href: "/products/text-to-speech" },
],
Legal: [
{ label: "Privacy", href: "/privacy" },
{ label: "Terms", href: "/terms" },
],
};

const Footer = () => {
    return (
    <footer className="py-12 px-6 md:px-12 lg:px-20 border-t border-gray-800 w-full bg-[#0a0f1a]">
        <div className="max-w-7xl mx-auto">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-8">
            {/* Logo & Social */}
            <div className="col-span-2">
                <Link href="/" className="flex items-center gap-2 mb-4">
                <Image src="/logo.svg" alt="Logo" width={20} height={20} />
                <span className="font-semibold text-lg text-white">Muejam</span>
                </Link>

                <p className="text-gray-400 text-sm mb-4 max-w-xs">
                The all-in-one platform for Arabic content creators and storytellers.
                </p>

                <div className="flex items-center gap-3">
                <Link
                    href="https://twitter.com/muejam"
                    target="_blank"
                    rel="noreferrer"
                    className="text-gray-400 hover:text-white transition-colors"
                    aria-label="Twitter"
                >
                    <FaTwitter size={16} />
                </Link>

                <Link
                    href="https://instagram.com/muejam"
                    target="_blank"
                    rel="noreferrer"
                    className="text-gray-400 hover:text-white transition-colors"
                    aria-label="Instagram"
                >
                    <FaInstagram size={16} />
                </Link>

                <Link
                    href="https://youtube.com/@muejam"
                    target="_blank"
                    rel="noreferrer"
                    className="text-gray-400 hover:text-white transition-colors"
                    aria-label="YouTube"
                >
                    <FaYoutube size={16} />
                </Link>

                <Link
                    href="https://linkedin.com/company/muejam"
                    target="_blank"
                    rel="noreferrer"
                    className="text-gray-400 hover:text-white transition-colors"
                    aria-label="LinkedIn"
                >
                    <FaLinkedin size={16} />
                </Link>
                </div>
            </div>

            {/* Link Columns */}
            {Object.entries(footerLinks).map(([title, links]) => (
                <div key={title}>
                <h4 className="text-sm font-medium mb-3 text-white">{title}</h4>
                <ul className="space-y-2">
                    {links.map((item) => (
                    <li key={item.href}>
                        <Link
                        href={item.href}
                        className="text-gray-400 text-sm hover:text-white transition-colors"
                        >
                        {item.label}
                        </Link>
                    </li>
                    ))}
                </ul>
                </div>
            ))}
            </div>

            {/* Bottom Bar */}
            <div className="mt-12 pt-8 border-t border-gray-800 flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-gray-400 text-sm">
                © {new Date().getFullYear()} Muejam. All rights reserved.
            </p>

            <div className="flex items-center gap-6">
                <Link
                href="/privacy"
                className="text-gray-400 text-sm hover:text-white transition-colors"
                >
                Privacy Policy
                </Link>
                <Link
                href="/terms"
                className="text-gray-400 text-sm hover:text-white transition-colors"
                >
                Terms of Service
                </Link>
            </div>
            </div>
        </div>
    </footer>
    )
}

export default Footer

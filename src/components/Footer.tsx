"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  FaInstagram,
  FaYoutube,
  FaLinkedin,
  FaFacebook,
  FaPhoneAlt,
} from "react-icons/fa";
import { useLanguage } from "@/contexts/LanguageContext";
import HijriDate from "./HijriDate";

const Footer = () => {
  const { t, locale } = useLanguage();

  const footerLinks: Record<string, { label: string; href: string }[]> = {
    [t.footer.sections.product.title]: [
      {
        label: t.footer.sections.product.links.studio,
        href: "/projects",
      },
      {
        label: t.footer.sections.product.links.pricing,
        href: "/pricing",
      },
      {
        label: t.footer.sections.product.links.tts,
        href: "/creators/tts",
      },
      {
        label: t.footer.sections.product.links.voice,
        href: "/creators/clone",
      },
    ],

    [t.footer.sections.solutions.title]: [
      {
        label: t.footer.sections.solutions.links.marketers,
        href: "/solutions/marketers",
      },
      {
        label: t.footer.sections.solutions.links.creators,
        href: "/solutions/content-creators",
      },
    ],

    [t.footer.sections.company.title]: [
      {
        label: t.footer.sections.company.links.about,
        href: "/",
      },
      {
        label: t.footer.sections.company.links.contact,
        href: "/contact",
      },
    ],

    [t.footer.sections.legal.title]: [
      {
        label: t.footer.sections.legal.links.privacy,
        href: `/${locale}/privacy`,
      },
      {
        label: t.footer.sections.legal.links.terms,
        href: `/${locale}/terms`,
      },
    ],
  };

  return (
    <footer className="py-12 px-6 md:px-12 lg:px-20 border-t border-gray-400 w-full">
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-35">
          {/* Logo & Social */}
          <div className="col-span-2">
            <Link href="/" className="flex items-center mb-4">
              <Image src="/logo-full.png" alt="Muejam Studio Logo" width={200} height={200} className="h-20 w-auto object-contain" />
            </Link>

            <p className="text-gray-400 text-sm mb-4 max-w-xs">
              {t.footer.description}
            </p>

            <div className="flex flex-col gap-2 mt-4 mb-4">
              <a
                href="tel:+201555222467"
                className="flex items-center gap-2 text-gray-400 hover:text-white transition-colors text-sm"
                // dir="ltr"
              >
                <FaPhoneAlt size={14} />
                <span>+20 155 522 2467</span>
              </a>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="https://www.facebook.com/Muejam"
                target="_blank"
                rel="noreferrer"
                className="text-gray-400 hover:text-white transition-colors"
                aria-label="Facebook"
              >
                <FaFacebook size={16} />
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
                href="https://youtube.com"
                target="_blank"
                rel="noreferrer"
                className="text-gray-400 hover:text-white transition-colors"
                aria-label="YouTube"
              >
                <FaYoutube size={16} />
              </Link>

              <Link
                href="https://www.linkedin.com/company/muejam/"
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
              <h4 className="text-sm font-medium mb-3">{title}</h4>

              <ul className="space-y-2">
                {links.map((item) => (
                  <li key={item.label}>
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
        <div className="mt-12 pt-8 border-t border-gray-400 flex flex-col md:flex-row items-center justify-between gap-4">
          <p className="text-gray-400 text-sm flex items-center flex-wrap gap-2">
            <span>© {new Date().getFullYear()} Muejam. {t.footer.allRightsReserved}</span>
            <span className="hidden sm:inline">•</span>
            <HijriDate />
          </p>

          <div className="flex items-center gap-6">
            <Link href={`/${locale}/privacy`} className="hover:text-blue-500 transition-colors">
              {t.footer.privacyPolicy}
            </Link>
            <span className="text-gray-600">•</span>
            <Link href={`/${locale}/terms`} className="hover:text-blue-500 transition-colors">
              {t.footer.termsOfService}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
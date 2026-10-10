"use client";
import React, { useEffect, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";

export default function HijriDate() {
    const { t, locale } = useLanguage();
    const [hijri, setHijri] = useState("");

    useEffect(() => {
        try {
            const date = new Date();
            const formatLocale = locale === "ar" ? "ar-SA-u-ca-islamic" : "en-US-u-ca-islamic";
            const formatter = new Intl.DateTimeFormat(formatLocale, {
                day: "numeric",
                month: "long",
                year: "numeric"
            });
            setHijri(formatter.format(date));
        } catch (e) {
            console.error(e);
        }
    }, [locale]);

    if (!hijri) return null;

    return (
        <span className="text-gray-500 text-sm">
            {t.footer.hijriLabel && `${t.footer.hijriLabel} `}{hijri}
        </span>
    );
}

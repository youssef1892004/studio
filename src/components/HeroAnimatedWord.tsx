"use client";
import React, { useState, useEffect } from "react";
import { useLanguage } from "@/contexts/LanguageContext";

const wordsEn = ["Motion", "Content", "Stories", "Impact", "Videos"];
const wordsAr = ["حركة", "محتوى", "قصص", "تأثير", "فيديوهات"];

export default function HeroAnimatedWord() {
    const { locale } = useLanguage();
    const isAr = locale === "ar";
    const words = isAr ? wordsAr : wordsEn;
    const [index, setIndex] = useState(0);

    useEffect(() => {
        const interval = setInterval(() => {
            setIndex((prev) => (prev + 1) % words.length);
        }, 2500);
        return () => clearInterval(interval);
    }, [words.length]);

    return (
        <span className="relative inline-block">
            <span className="relative inline-flex flex-col h-[1.2em] overflow-hidden align-bottom">
                <span
                    key={`${locale}-${index}`}
                    className="relative z-10 text-yellow-500 block animate-slideUpFade whitespace-nowrap"
                >
                    {words[index]}
                </span>
            </span>
            <svg
                className={`absolute -top-3 w-14 h-14 text-white opacity-70 ${
                    isAr ? "-left-16" : "-right-16"
                }`}
                viewBox="0 0 24 24"
                fill="currentColor"
            >
                <path d="M12 2l1.5 4.5L18 8l-4.5 1.5L12 14l-1.5-4.5L6 8l4.5-1.5z" />
                <path d="M19 14l.8 2.4L22 17l-2.2.6L19 20l-.8-2.4L16 17l2.2-.6z" opacity="0.6" />
                <path d="M5 17l.5 1.5L7 19l-1.5.5L5 21l-.5-1.5L3 19l1.5-.5z" opacity="0.4" />
            </svg>
        </span>
    );
}

"use client";

import React, { useState } from "react";
import { FaChevronDown } from "react-icons/fa";
import Link from "next/link";
import { useLanguage } from "@/contexts/LanguageContext";

export const FAQQuestion = () => {
    const [openIndex, setOpenIndex] = useState(0);

    const { t, locale } = useLanguage();

    const faqs = [
        {
            question: t.faq.items["1"].question,
            answer: t.faq.items["1"].answer,
        },
        {
            question: t.faq.items["2"].question,
            answer: t.faq.items["2"].answer,
        },
        {
            question: t.faq.items["3"].question,
            answer: t.faq.items["3"].answer,
        },
        {
            question: t.faq.items["4"].question,
            answer: t.faq.items["4"].answer,
        },
        {
            question: t.faq.items["5"].question,
            answer: t.faq.items["5"].answer,
        },
        {
            question: t.faq.items["6"].question,
            answer: t.faq.items["6"].answer,
        },
        {
            question: t.faq.items["7"].question,
            answer: t.faq.items["7"].answer,
        },
        {
            question: t.faq.items["8"].question,
            answer: t.faq.items["8"].answer,
        },
    ];

    const toggleFAQ = (index: number) => {
        setOpenIndex(openIndex === index ? -1 : index);
    };

    return (
        <section className="px-6 md:px-12 lg:px-20">
            <div className="max-w-4xl mx-auto mb-20">
                <h2 className="text-3xl font-semibold text-center mb-8">
                    {t.faq.title}
                </h2>

                <div className="space-y-3">
                    {faqs.map((faq, index) => {
                        const expanded = openIndex === index;

                        return (
                            <div
                                key={index}
                                className={`rounded-lg overflow-hidden ${
                                    expanded
                                        ? "bg-slate-800/30"
                                        : "bg-slate-800/50"
                                } p-2`}
                            >
                                <button
                                    onClick={() => toggleFAQ(index)}
                                    className={`w-full flex items-center justify-between p-4 ${
                                        locale === "ar"
                                            ? "text-right"
                                            : "text-left"
                                    }`}
                                >
                                    <span className="font-medium text-slate-200">
                                        {faq.question}
                                    </span>

                                    <FaChevronDown
                                        className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${
                                            expanded ? "rotate-180" : ""
                                        }`}
                                    />
                                </button>

                                {expanded && faq.answer && (
                                    <div
                                        className={`px-4 pb-4 ${
                                            locale === "ar"
                                                ? "text-right"
                                                : "text-left"
                                        }`}
                                    >
                                        <p className="text-slate-400 text-sm leading-relaxed">
                                            {faq.answer}
                                        </p>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                <div className="text-center px-8 md:px-16 lg:px-24 mt-20">
                    <h2 className="text-3xl font-semibold mb-5">
                        {t.faq.bottomTitle}
                    </h2>

                    <p className="text-slate-400 text-lg mb-6">
                        {t.faq.bottomDescription}
                    </p>

                    <Link
                        href="/register"
                        className="inline-block bg-yellow-500 text-gray-800 hover:bg-yellow-400 font-semibold px-14 py-3 rounded-2xl transition-colors cursor-pointer duration-200"
                    >
                        {t.faq.button}
                    </Link>
                </div>
            </div>
        </section>
    );
};

export default FAQQuestion;
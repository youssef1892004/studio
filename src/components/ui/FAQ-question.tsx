"use client";
import React from 'react'
import { useState } from "react";
import { FaChevronDown } from "react-icons/fa";
import Link from 'next/link';

const faqs = [
    {
        question: "Can I use Muejam Studio for free?",
        answer:
        "Yes! The basic plan is free. You can create projects, generate voices, and edit your timeline. Export and premium voice features require a paid plan.",
    },
    {
        question: "What Arabic dialects do you support?",
        answer:
        "We support 30+ Arabic dialects including Egyptian, Saudi, Emirati, Levantine, and Moroccan — all with natural, context-aware pronunciation.",
    },
    { question: "Why should I upgrade to a paid plan?" },
    { question: "What payment methods can I use?" },
    { question: "How does team billing work?" },
    { question: "How can I cancel my subscription?" },
    { question: "Can I use generated voices commercially (YouTube monetization)?" },
    { question: "Do I need powerful hardware to use the studio?" },
];

export const FAQQuestion = () => {
    const [openIndex, setOpenIndex] = useState(0);
    const toggleFAQ = (index: number) => {
        setOpenIndex(openIndex === index ? -1 : index);
    };
    return (
        <section className="px-6 md:px-12 lg:px-20">
        <div className="max-w-4xl mx-auto mb-20">
            <h2 className="text-3xl font-semibold text-center mb-8">
            Frequently Asked Questions
            </h2>

            <div className="space-y-3">
            {faqs.map((faq, index) => {
                const expanded = openIndex === index;

                return (
                <div
                    key={index}
                    className={`rounded-lg overflow-hidden ${
                    expanded ? "bg-slate-800/30" : "bg-slate-800/50"
                    } p-2`}
                >
                    <button
                    onClick={() => toggleFAQ(index)}
                    className="w-full flex items-center justify-between p-4 text-left"
                    >
                    <span className="font-medium text-slate-200">
                        {faq.question}
                    </span>

                    <FaChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform ${
                        expanded ? "rotate-180" : ""
                        }`}
                    />
                    </button>

                    {expanded && faq.answer && (
                    <div className="px-4 pb-4">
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
                Start creating content in minutes!
                </h2>

                <p className="text-slate-400 text-lg mb-6">
                From idea to publishing — everything you need to create better content faster.
                </p>

                <Link
                    href="/register"
                    className="inline-block bg-yellow-500 text-gray-800 hover:bg-yellow-400 font-semibold px-14 py-3 rounded-2xl transition-colors cursor-pointer duration-200"
                    >
                    Try for free
                </Link>
            </div>
        </div>
        </section>
    );
}

export default FAQQuestion

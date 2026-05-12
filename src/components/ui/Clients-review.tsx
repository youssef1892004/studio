"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
    FaStar,
    FaChevronLeft,
    FaChevronRight,
} from "react-icons/fa";
import { useLanguage } from "@/contexts/LanguageContext";

const getSlidesPerView = (width: number) => {
    if (width >= 1024) return 3;
    if (width >= 768) return 2;
    return 1;
};

export function ClientsReview() {
    const [currentIndex, setCurrentIndex] = useState(0);
    const [slidesPerView, setSlidesPerView] = useState(3);
    const [isPaused, setIsPaused] = useState(false);

    const { t, locale } = useLanguage();

    const reviews = [
        {
            id: 1,
            name: t.reviews.items["1"].name,
            role: t.reviews.items["1"].role,
            text: t.reviews.items["1"].text,
            avatar: "/avatarM.svg",
        },
        {
            id: 2,
            name: t.reviews.items["2"].name,
            role: t.reviews.items["2"].role,
            text: t.reviews.items["2"].text,
            avatar: "/avatarM.svg",
        },
        {
            id: 3,
            name: t.reviews.items["3"].name,
            role: t.reviews.items["3"].role,
            text: t.reviews.items["3"].text,
            avatar: "/avatarM.svg",
        },
        {
            id: 4,
            name: t.reviews.items["4"].name,
            role: t.reviews.items["4"].role,
            text: t.reviews.items["4"].text,
            avatar: "/avatarM.svg",
        },
        {
            id: 5,
            name: t.reviews.items["5"].name,
            role: t.reviews.items["5"].role,
            text: t.reviews.items["5"].text,
            avatar: "/avatarM.svg",
        },
        {
            id: 6,
            name: t.reviews.items["6"].name,
            role: t.reviews.items["6"].role,
            text: t.reviews.items["6"].text,
            avatar: "/avatarM.svg",
        },
    ];

    const displayedReviews =
        locale === "ar" ? [...reviews].reverse() : reviews;

    const touchStartX = useRef(0);
    const touchEndX = useRef(0);

    useEffect(() => {
        const handleResize = () => {
            const newSlidesPerView = getSlidesPerView(window.innerWidth);
            setSlidesPerView(newSlidesPerView);
        };

        handleResize();
        window.addEventListener("resize", handleResize);

        return () => window.removeEventListener("resize", handleResize);
    }, []);

    const maxIndex = Math.max(0, displayedReviews.length - slidesPerView);
    const totalDots = maxIndex + 1;

    const nextSlide = () => {
        setCurrentIndex((prev) => (prev >= maxIndex ? 0 : prev + 1));
    };

    const prevSlide = () => {
        setCurrentIndex((prev) => (prev <= 0 ? maxIndex : prev - 1));
    };

    useEffect(() => {
        if (isPaused) return;

        const interval = setInterval(() => {
            nextSlide();
        }, 5000);

        return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPaused, maxIndex]);

    useEffect(() => {
        if (currentIndex > maxIndex) {
            setCurrentIndex(maxIndex);
        }
    }, [maxIndex, currentIndex]);

    const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
        touchStartX.current = e.changedTouches[0].clientX;
    };

    const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
        touchEndX.current = e.changedTouches[0].clientX;

        const distance = touchStartX.current - touchEndX.current;

        if (distance > 50) nextSlide();
        if (distance < -50) prevSlide();
    };

    const translatePercentage =
        (100 / slidesPerView) * currentIndex;

    const transformValue =
        locale === "ar"
            ? `translateX(${translatePercentage}%)`
            : `translateX(-${translatePercentage}%)`;

    return (
        <section className="px-6 md:px-12 lg:px-20">
            <div className="max-w-5xl mx-auto my-32">
                <h2 className="text-3xl font-semibold text-center mb-16">
                    {t.reviews.title}
                </h2>

                <div
                    className="relative"
                    onMouseEnter={() => setIsPaused(true)}
                    onMouseLeave={() => setIsPaused(false)}
                >
                    <div
                        className="overflow-hidden"
                        onTouchStart={handleTouchStart}
                        onTouchEnd={handleTouchEnd}
                    >
                        <div
                            className="flex transition-transform duration-700 ease-in-out"
                            style={{
                                transform: transformValue,
                            }}
                        >
                            {displayedReviews.map((review) => (
                                <div
                                    key={review.id}
                                    className="w-full md:w-1/2 lg:w-1/3 flex-shrink-0 px-2 pt-6"
                                >
                                    <div className="bg-white rounded-lg p-5 relative h-full min-h-[170px] flex flex-col justify-between">
                                        <div>
                                            <div
                                                className={`absolute -top-6 ${
                                                    locale === "ar"
                                                        ? "right-4"
                                                        : "left-4"
                                                }`}
                                            >
                                                <Image
                                                    src={review.avatar}
                                                    width={48}
                                                    height={48}
                                                    alt={review.name}
                                                    className="w-12 h-12 rounded-full object-cover border-2 border-white"
                                                />
                                            </div>

                                            <div className="flex justify-end mb-3">
                                                <div className="flex gap-0.5">
                                                    {[...Array(5)].map((_, i) => (
                                                        <FaStar
                                                            key={i}
                                                            className="w-3 h-3 text-amber-400"
                                                        />
                                                    ))}
                                                </div>
                                            </div>

                                            <p
                                                className={`text-slate-600 leading-relaxed mb-4 text-sm ${
                                                    locale === "ar"
                                                        ? "text-right"
                                                        : "text-left"
                                                }`}
                                            >
                                                {review.text}
                                            </p>
                                        </div>

                                        <div className="border-t pt-2">
                                            <p
                                                className={`text-slate-800 font-semibold text-sm ${
                                                    locale === "ar"
                                                        ? "text-right"
                                                        : "text-left"
                                                }`}
                                            >
                                                {review.name}
                                            </p>

                                            <p
                                                className={`text-slate-500 text-xs ${
                                                    locale === "ar"
                                                        ? "text-right"
                                                        : "text-left"
                                                }`}
                                            >
                                                {review.role}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* <button
                        type="button"
                        onClick={prevSlide}
                        className="hidden md:flex absolute -left-10 top-1/2 -translate-y-1/2 -translate-x-4 w-10 h-10 items-center justify-center rounded-full bg-white text-slate-800 shadow-md hover:bg-slate-100 transition-colors"
                        aria-label="Previous reviews"
                    >
                        <FaChevronLeft size={14} />
                    </button>

                    <button
                        type="button"
                        onClick={nextSlide}
                        className="hidden md:flex absolute -right-10 top-1/2 -translate-y-1/2 translate-x-4 w-10 h-10 items-center justify-center rounded-full bg-white text-slate-800 shadow-md hover:bg-slate-100 transition-colors"
                        aria-label="Next reviews"
                    >
                        <FaChevronRight size={14} />
                    </button> */}
                </div>

                <div className="flex justify-center gap-2 mt-8">
                    {Array.from({ length: totalDots }).map((_, i) => (
                        <button
                            key={i}
                            type="button"
                            onClick={() => setCurrentIndex(i)}
                            className={`h-2 rounded-full transition-all ${
                                currentIndex === i
                                    ? "w-6 bg-amber-400"
                                    : "w-2 bg-slate-500 hover:bg-slate-400"
                            }`}
                            aria-label={`Go to review group ${i + 1}`}
                        />
                    ))}
                </div>
            </div>
        </section>
    );
}

export default ClientsReview;
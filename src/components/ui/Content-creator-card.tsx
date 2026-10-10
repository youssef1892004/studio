"use client";
import Image from "next/image";
import Link from "next/link";
import { FaArrowRight , FaArrowLeft} from "react-icons/fa";
import { useLanguage } from "@/contexts/LanguageContext";
export default function ExploreLink({ href }: { href: string }) {
    const { t, locale } = useLanguage();
    href = "/creators";
    return (
        <Link
        href={`/${locale}${href}`}
        className="inline-flex items-center gap-2 text-gray-200 underline underline-offset-4 text-sm hover:text-yellow-500 transition-colors"
        >
        {t.content.link}
        {locale === "ar" ? <FaArrowLeft size={14} /> : <FaArrowRight size={14} />}
        </Link>
    );
    }

    function ImageCard({ src }: { src: string }) {
    return (
        <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-gray-800">
        <Image
            src={src}
            alt="Creator"
            fill
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 50vw"
            priority={false}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        </div>
    );
    }

    function TextCard({ title, description, href }: { title: string; description: string; href: string }) {
    return (
        <div className="bg-gray-800/40 border border-gray-200 rounded-2xl p-6 flex flex-col justify-center">
        <h3 className="text-white font-semibold mb-2 text-lg">{title}</h3>
        <p className="text-gray-400 leading-relaxed mb-4">{description}</p>
        <ExploreLink href={href} />
        </div>
    );
    }

    export function ContentEngine() {
        const { t } = useLanguage();
        const contentItems = [
    {
        id: 1,
        title: t.content.items["1"].title,
        description: t.content.items["1"].description,
        image: "/creator2.png",
        href: "/solutions/marketers",
    },
    {
        id: 2,
        title: t.content.items["2"].title,
        description: t.content.items["2"].description,
        image: "/creator.jpg",
        href: "/solutions/content-creators",
    },
    {
        id: 3,
        title: t.content.items["3"].title,
        description: t.content.items["3"].description,
        image: null,
        href: "#",
    },
    {
        id: 4,
        title: t.content.items["4"].title,
        description: t.content.items["4"].description,
        image: null,
        href: "#",
    },
];

    return (
        <>
            <section className="py-12 px-6 md:px-12 lg:px-20">
            <div className="max-w-5xl mx-auto mt-28">
                {/* Section Header */}
                <div className="text-center mb-10">
                <h2 className="text-2xl md:text-3xl font-semibold text-white mb-2">
                    {t.content.hLine}
                </h2>
                <p className="text-gray-500 text-lg">
                    {t.content.para}
                </p>
                </div>

                {/* Content Grid */}
                <div className="space-y-4">
                {/* Row 1: Image Left + Text Right */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {contentItems[0].image ? <ImageCard src={contentItems[0].image} /> : null}
                    <div className="grid gap-1.5">
                        <TextCard
                        title={contentItems[2].title}
                        description={contentItems[2].description}
                        href={contentItems[2].href}
                        />
                        <TextCard
                        title={contentItems[1].title}
                        description={contentItems[1].description}
                        href={contentItems[1].href}
                        />
                    </div>
                </div>

                {/* Row 2: Text Left + Image Right */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="grid gap-1.5">
                        <TextCard
                        title={contentItems[3].title}
                        description={contentItems[3].description}
                        href={contentItems[3].href}
                        />
                        <TextCard
                        title={contentItems[0].title}
                        description={contentItems[0].description}
                        href={contentItems[0].href}
                        />
                    </div>
                    {contentItems[1].image ? <ImageCard src={contentItems[1].image} /> : null}
                </div>
                </div>
            </div>
            </section>
            <div className="text-center mb-22 mt-10">
                <p className="text-slate-100 text-2xl mb-4">
                {t.content.qes}
                </p>

                <p className="text-slate-100 text-xl mb-4">
                {t.content.ans}
                </p>

                <Link
                href="/register"
                className="inline-block bg-yellow-500 text-gray-800 hover:bg-yellow-400 transition-colors cursor-pointer duration-200 font-semibold px-10 py-3 rounded-2xl mt-4"
                >
                    {t.content.btn}
                </Link>
            </div>
        </>
    );
}

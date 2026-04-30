import Image from "next/image";
import Link from "next/link";
import { FaArrowRight } from "react-icons/fa";

const contentItems = [
    {
        id: 1,
        title: "For Marketers",
        description:
        "Scale your campaigns with AI-generated voiceovers and high-quality localized video content.",
        image: "/creator2.png",
        href: "/solutions/marketers",
    },
    {
        id: 2,
        title: "For Content Creators",
        description:
        "Streamline your workflow and produce high-quality videos and podcasts faster than ever before.",
        image: "/creator.jpg",
        href: "/solutions/content-creators",
    },
    {
        id: 3,
        title: "Voice Cloning (Soon)",
        description: "Create a digital replica of your voice to narrate videos flawlessly in any language.",
        image: null,
        href: "#",
    },
    {
        id: 4,
        title: "Text to Speech (Soon)",
        description: "Transform written text into natural-sounding Arabic speech with diverse, high-fidelity AI voices.",
        image: null,
        href: "#",
    },
];

function ExploreLink({ href }: { href: string }) {
    return (
        <Link
        href={href}
        className="inline-flex items-center gap-2 text-gray-200 underline underline-offset-4 text-sm hover:text-yellow-500 transition-colors"
        >
        Explore more
        <FaArrowRight size={14} />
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
    return (
        <>
            <section className="py-12 px-6 md:px-12 lg:px-20">
            <div className="max-w-5xl mx-auto mt-28">
                {/* Section Header */}
                <div className="text-center mb-10">
                <h2 className="text-2xl md:text-3xl font-semibold text-white mb-2">
                    One content engine. Built for every creator
                </h2>
                <p className="text-gray-500 text-lg">
                    From solo creators to enterprise teams, we have got you covered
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
                New to video editing?
                </p>

                <p className="text-slate-100 text-xl mb-4">
                Start simple — and grow as your skills grow.
                </p>

                <Link
                href="/register"
                className="inline-block bg-yellow-500 text-gray-800 hover:bg-yellow-400 transition-colors cursor-pointer duration-200  text-slate-900 font-semibold px-10 py-3 rounded-2xl mt-4"
                >
                Try for free
                </Link>
            </div>
        </>
    );
}

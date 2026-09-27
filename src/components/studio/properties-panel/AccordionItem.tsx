export const AccordionItem = ({
    title,
    isOpen,
    onToggle,
    children,
    icon: Icon,
}: any) => (
    <div className="border-b border-[#333]/50 last:border-0">
        <button
            onClick={onToggle}
            className="w-full flex items-center justify-between py-3 px-4 hover:bg-white/5 transition-colors"
        >
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-300 uppercase tracking-wider">
                {Icon && <Icon size={14} className="text-gray-500" />}
                <span>{title}</span>
            </div>
            <div
                className={`transform transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
            >
                <svg
                    width="10"
                    height="6"
                    viewBox="0 0 10 6"
                    fill="none"
                    className="text-gray-500"
                >
                    <path
                        d="M1 1L5 5L9 1"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </svg>
            </div>
        </button>
        {isOpen && <div className="px-4 pb-4">{children}</div>}
    </div>
);

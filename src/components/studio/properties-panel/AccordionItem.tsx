import React from 'react';
import { RotateCcw, ChevronDown } from 'lucide-react';

interface AccordionItemProps {
    title: string;
    isOpen: boolean;
    onToggle: () => void;
    children: React.ReactNode;
    icon?: React.ComponentType<{ size?: number | string; className?: string }> | React.ComponentType<any>;
    badge?: string | number | null;
    onReset?: (e: React.MouseEvent) => void;
    resetTitle?: string;
}

export const AccordionItem = ({
    title,
    isOpen,
    onToggle,
    children,
    icon: Icon,
    badge,
    onReset,
    resetTitle = 'Reset section',
}: AccordionItemProps) => (
    <div className="border-b border-[#1e2636] last:border-0 bg-[#0d1117]">
        <div className="w-full flex items-center justify-between px-3.5 py-2.5 hover:bg-[#151b26] transition-colors select-none">
            <button
                type="button"
                onClick={onToggle}
                className="flex-1 flex items-center gap-2 text-left focus:outline-none"
            >
                {Icon && (
                    <Icon
                        size={13}
                        className={isOpen ? 'text-blue-400' : 'text-slate-500'}
                    />
                )}
                <span
                    className={`text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                        isOpen ? 'text-slate-100' : 'text-slate-400'
                    }`}
                >
                    {title}
                </span>
                {badge !== undefined && badge !== null && badge !== '' && (
                    <span className="px-1.5 py-0.5 text-[9px] font-mono font-semibold rounded bg-blue-500/15 text-blue-400 border border-blue-500/25">
                        {badge}
                    </span>
                )}
            </button>

            <div className="flex items-center gap-1.5">
                {onReset && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onReset(e);
                        }}
                        title={resetTitle}
                        className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-800/80 transition-colors"
                    >
                        <RotateCcw size={11} />
                    </button>
                )}
                <button
                    type="button"
                    onClick={onToggle}
                    className="p-0.5 text-slate-500 hover:text-slate-300 transition-colors"
                >
                    <ChevronDown
                        size={13}
                        className={`transform transition-transform duration-150 ${
                            isOpen ? 'rotate-180 text-slate-300' : ''
                        }`}
                    />
                </button>
            </div>
        </div>
        {isOpen && <div className="px-3.5 pb-3.5 pt-1">{children}</div>}
    </div>
);

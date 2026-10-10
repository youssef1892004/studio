import { Sparkles } from 'lucide-react';
import type { PropertiesPanelProps, SelectedItem } from './types';
import { AccordionItem } from './AccordionItem';

interface AnimationControlsProps {
    selectedItem: SelectedItem;
    onUpdateAnimation: NonNullable<PropertiesPanelProps['onUpdateAnimation']>;
    openSections: string[];
    toggleSection: (section: string) => void;
    setAnimationTab: (tab: 'in' | 'out') => void;
    animationTab: 'in' | 'out';
}

/** In / out animation picker (shared by every clip type). */
export function AnimationControls({
    selectedItem,
    onUpdateAnimation,
    openSections,
    toggleSection,
    setAnimationTab,
    animationTab,
}: AnimationControlsProps) {
    return (
        <AccordionItem
            title="Animations"
            isOpen={openSections.includes('animation')}
            onToggle={() => toggleSection('animation')}
            icon={Sparkles}
        >
            <div className="space-y-4 pt-1">
                <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                    {(['in', 'out'] as const).map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setAnimationTab(tab)}
                            className={`flex-1 py-1.5 text-xs rounded-md transition-all capitalize font-medium ${animationTab === tab ? 'bg-primary text-white shadow-sm' : 'text-gray-500 hover:text-white'}`}
                        >
                            {tab}
                        </button>
                    ))}
                </div>

                <div className="space-y-3">
                    <div className="space-y-1.5">
                        <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">
                            Type
                        </label>
                        <select
                            value={
                                selectedItem.animation?.[animationTab]?.type ||
                                'none'
                            }
                            onChange={(e) => {
                                const newType = e.target.value as any;
                                const currentAnim = selectedItem.animation?.[
                                    animationTab
                                ] || { duration: 0.5 };
                                onUpdateAnimation({
                                    ...selectedItem.animation,
                                    [animationTab]:
                                        newType === 'none'
                                            ? { type: 'none' }
                                            : { ...currentAnim, type: newType },
                                });
                            }}
                            className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-xs text-gray-200 rounded-md p-2 outline-none transition-all cursor-pointer"
                        >
                            <option value="none">None</option>
                            <option value="fade">Fade</option>
                            <option value="slide">Slide</option>
                            <option value="scale">Scale</option>
                            <option value="pop">Pop</option>
                        </select>
                    </div>

                    {selectedItem.animation?.[animationTab]?.type &&
                        selectedItem.animation?.[animationTab]?.type !==
                            'none' && (
                            <div className="space-y-3 pt-3 border-t border-white/5 animate-in fade-in slide-in-from-top-1 duration-200">
                                {selectedItem.animation?.[animationTab]
                                    ?.type === 'slide' && (
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">
                                            Direction
                                        </label>
                                        <div className="grid grid-cols-4 gap-2">
                                            {[
                                                'up',
                                                'down',
                                                'left',
                                                'right',
                                            ].map((dir) => (
                                                <button
                                                    key={dir}
                                                    onClick={() =>
                                                        onUpdateAnimation({
                                                            ...selectedItem.animation,
                                                            [animationTab]: {
                                                                ...selectedItem
                                                                    .animation?.[
                                                                    animationTab
                                                                ],
                                                                direction: dir,
                                                            },
                                                        })
                                                    }
                                                    className={`py-1.5 text-[10px] rounded-md border transition-all uppercase ${selectedItem.animation?.[animationTab]?.direction === dir ? 'bg-primary/20 border-primary text-primary font-medium' : 'bg-[#1A1A1A] border-white/5 text-gray-500 hover:border-white/10 hover:text-gray-300'}`}
                                                >
                                                    {dir}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <div className="space-y-2">
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-gray-400 font-medium">
                                            Duration
                                        </span>
                                        <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                            {selectedItem.animation?.[
                                                animationTab
                                            ]?.duration || 0.5}
                                            s
                                        </span>
                                    </div>
                                    <input
                                        type="range"
                                        min="0.1"
                                        max="2"
                                        step="0.1"
                                        value={
                                            selectedItem.animation?.[
                                                animationTab
                                            ]?.duration || 0.5
                                        }
                                        onChange={(e) =>
                                            onUpdateAnimation({
                                                ...selectedItem.animation,
                                                [animationTab]: {
                                                    ...selectedItem.animation?.[
                                                        animationTab
                                                    ],
                                                    duration: parseFloat(
                                                        e.target.value,
                                                    ),
                                                },
                                            })
                                        }
                                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                                    />
                                </div>
                            </div>
                        )}
                </div>
            </div>
        </AccordionItem>
    );
}

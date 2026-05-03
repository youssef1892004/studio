'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Bot, X, Send, PlusCircle, Sparkles, Loader2 } from 'lucide-react';
import { StudioBlock } from '@/lib/types';

interface ScriptAssistantProps {
    projectTitle: string;
    projectDescription: string;
    timelineBlocks: StudioBlock[];
    onAddBlock: (content: string) => void;
}

interface Message {
    id: string;
    role: 'user' | 'assistant';
    content: string;
}

export default function ScriptAssistant({ projectTitle, projectDescription, timelineBlocks, onAddBlock }: ScriptAssistantProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [hasGreeted, setHasGreeted] = useState(false);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [messages, setMessages] = useState<Message[]>([
        {
            id: 'welcome',
            role: 'assistant',
            content: 'مرحباً! أنا المساعد الذكي الخاص بك من "معجم". أنا هنا لمساعدتك في كتابة سكربت الفيديو، تنسيق التفريغ الصوتي، وكتابة وصف احترافي لمشروعك. كيف يمكنني مساعدتك اليوم؟\n\nتذكر: لكتابة سكربت، اطلب مني بوضوح وسأقوم بتجهيزه لك!'
        }
    ]);

    const handleSend = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!input.trim() || isLoading) return;

        const userMsg: Message = { id: Date.now().toString(), role: 'user', content: input.trim() };
        setMessages(prev => [...prev, userMsg]);
        setInput('');
        setIsLoading(true);

        try {
            const context = {
                projectDescription: `${projectTitle} - ${projectDescription}`,
                transcripts: timelineBlocks.map(b => b.content)
            };

            const apiMessages = [...messages, userMsg].map(m => ({
                role: m.role,
                content: m.content
            }));

            // Add instruction for SCRIPT_BLOCK formatting
            const instructionMsg = {
                role: 'system',
                content: `IMPORTANT WORKFLOW INSTRUCTION: When writing or generating the actual video script, you MUST wrap it inside [SCRIPT_BLOCK] ... [/SCRIPT_BLOCK] so the UI can detect it. Example:\n[SCRIPT_BLOCK]\nمرحبا بكم في استوديو معجم\n[/SCRIPT_BLOCK]`
            };

            const res = await fetch('/api/ai/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    messages: [instructionMsg, ...apiMessages], 
                    context,
                    stream: true // Enable streaming
                })
            });

            if (!res.ok) throw new Error("Failed");
            if (!res.body) throw new Error("No body returned");

            const reader = res.body.getReader();
            const decoder = new TextDecoder('utf-8');
            const aiMsgId = Date.now().toString() + "-ai";

            // Initialize the AI message as empty
            setMessages(prev => [...prev, {
                id: aiMsgId,
                role: 'assistant',
                content: ''
            }]);

            let done = false;
            while (!done) {
                const { value, done: readerDone } = await reader.read();
                done = readerDone;
                if (value) {
                    const chunk = decoder.decode(value, { stream: true });
                    setMessages(prev => prev.map(m => 
                        m.id === aiMsgId ? { ...m, content: m.content + chunk } : m
                    ));
                }
            }
        } catch (err) {
            console.error("Chat error:", err);
            setMessages(prev => [...prev, {
                id: Date.now().toString() + "-err",
                role: 'assistant',
                content: "عذراً، حدث خطأ أثناء الاتصال. يرجى المحاولة مرة أخرى."
            }]);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        // Initialize audio (could be hosted on S3 or local public folder)
        // Here we use a generic placeholder URL, you should replace this with a real audio file
        audioRef.current = new Audio('/audio/assistant-welcome.mp3');
    }, []);

    const playGreeting = () => {
        if (!hasGreeted && audioRef.current) {
            audioRef.current.play().catch(e => console.warn('Autoplay prevented', e));
            setHasGreeted(true);
        }
    };

    const toggleOpen = () => {
        setIsOpen(!isOpen);
        if (!isOpen) {
            playGreeting();
        }
    };

    useEffect(() => {
        // Auto scroll to bottom when new messages arrive
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    // Helper to render message with custom [SCRIPT_BLOCK] parser
    const renderMessageContent = (content: string) => {
        const parts = content.split(/\[SCRIPT_BLOCK\]|\[\/SCRIPT_BLOCK\]/);
        
        return parts.map((part, index) => {
            // Even indices are normal text, odd indices are inside the script block
            if (index % 2 === 0) {
                return <span key={index} className="whitespace-pre-wrap leading-relaxed">{part}</span>;
            } else {
                return (
                    <div key={index} className="my-3 p-4 bg-primary/10 border border-primary/30 rounded-xl flex flex-col gap-3">
                        <span className="font-semibold text-primary text-sm flex items-center gap-2">
                            <Sparkles size={14} /> مقترح سكريبت
                        </span>
                        <p className="text-white/90 text-sm whitespace-pre-wrap">{part.trim()}</p>
                        <button
                            onClick={() => onAddBlock(part.trim())}
                            className="mt-2 flex items-center justify-center gap-2 w-full bg-primary hover:bg-primary/90 text-white py-2 rounded-lg text-sm font-medium transition-all"
                        >
                            <PlusCircle size={16} /> Insert into Timeline
                        </button>
                    </div>
                );
            }
        });
    };

    return (
        <div 
            className="fixed bottom-6 right-6 z-50 font-sans" 
            style={{ fontFamily: "'IBM Plex Sans Arabic', 'Tajawal', sans-serif" }}
            dir="rtl"
        >
            {/* Chat Window */}
            {isOpen && (
                <div className="absolute bottom-16 right-0 w-[380px] h-[550px] bg-black/40 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom-5 duration-300">
                    {/* Header */}
                    <div className="flex items-center justify-between p-4 border-b border-white/10 bg-black/20">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center relative">
                                <Bot className="w-5 h-5 text-primary" />
                                {isLoading && (
                                    <span className="absolute -bottom-1 -right-1 flex h-3 w-3">
                                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                                      <span className="relative inline-flex rounded-full h-3 w-3 bg-primary"></span>
                                    </span>
                                )}
                            </div>
                            <div>
                                <h3 className="text-white font-semibold text-sm">مساعد معجم الذكي</h3>
                                <p className="text-xs text-white/50">متخصص في السكريبت</p>
                            </div>
                        </div>
                        <button onClick={() => setIsOpen(false)} className="text-white/50 hover:text-white transition-colors p-2 bg-white/5 rounded-full hover:bg-white/10">
                            <X size={18} />
                        </button>
                    </div>

                    {/* Messages Area */}
                    <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4 scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
                        {messages.map((m) => (
                            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                <div className={`max-w-[85%] rounded-2xl p-3 text-sm ${m.role === 'user' ? 'bg-primary/20 border border-primary/30 text-white' : 'bg-white/5 border border-white/10 text-white/90'}`}>
                                    {renderMessageContent(m.content)}
                                </div>
                            </div>
                        ))}
                        <div ref={messagesEndRef} />
                    </div>

                    {/* Input Area */}
                    <div className="p-3 bg-black/40 border-t border-white/10">
                        <form onSubmit={handleSend} className="flex items-end gap-2 relative">
                            <textarea
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                placeholder="اكتب رسالتك هنا..."
                                className="w-full bg-white/5 border border-white/10 text-white text-sm rounded-xl py-3 px-4 pr-10 focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/50 resize-none h-[50px] scrollbar-thin max-h-[120px]"
                                rows={1}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        handleSend(e as any);
                                    }
                                }}
                            />
                            <button 
                                type="submit" 
                                disabled={!input?.trim() || isLoading}
                                className="absolute left-2 top-1/2 -translate-y-1/2 p-2 bg-primary text-white rounded-lg hover:bg-primary/90 disabled:opacity-50 disabled:hover:bg-primary transition-all"
                            >
                                {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} className="rtl:-scale-x-100" />}
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* Toggle Button */}
            <button 
                onClick={toggleOpen}
                className="w-14 h-14 bg-primary text-white rounded-full shadow-xl shadow-primary/20 flex items-center justify-center hover:scale-105 active:scale-95 transition-all relative border border-white/10"
            >
                {isOpen ? <X size={24} /> : (
                    <>
                        <Bot size={28} />
                        {!hasGreeted && (
                            <span className="absolute -top-1 -right-1 flex h-4 w-4">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                              <span className="relative inline-flex rounded-full h-4 w-4 bg-red-500 border border-black"></span>
                            </span>
                        )}
                    </>
                )}
            </button>
        </div>
    );
}

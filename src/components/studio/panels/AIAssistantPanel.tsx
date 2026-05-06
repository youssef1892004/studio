import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Send, Bot, User, Loader2 } from 'lucide-react';

interface AIAssistantPanelProps {
    project?: any;
    videoTrackItems?: any[];
}

interface Message {
    id: string;
    role: 'user' | 'assistant';
    content: string;
}

const AIAssistantPanel: React.FC<AIAssistantPanelProps> = ({ project, videoTrackItems = [] }) => {
    const [messages, setMessages] = useState<Message[]>([]);
    const [inputValue, setInputValue] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleSend = async () => {
        if (!inputValue.trim() || isLoading) return;

        const userMsg: Message = { id: Date.now().toString(), role: 'user', content: inputValue.trim() };
        setMessages(prev => [...prev, userMsg]);
        setInputValue('');
        setIsLoading(true);

        try {
            // Extract the transcripts from the timeline items
            const activeTranscripts = videoTrackItems
                .filter(item => item.transcript && item.transcript.length > 5)
                .map(item => item.transcript);

            const context = {
                projectDescription: project?.description,
                transcripts: activeTranscripts
            };

            // Prepare the payload (without the initial prompt if there are already messages, but we can pass all)
            const apiMessages = [...messages, userMsg].map(m => ({
                role: m.role,
                content: m.content
            }));

            const res = await fetch('/api/ai/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ messages: apiMessages, context })
            });

            if (!res.ok) throw new Error("Failed to get AI response");
            const data = await res.json();

            setMessages(prev => [...prev, {
                id: Date.now().toString() + "-ai",
                role: 'assistant',
                content: data.response
            }]);
        } catch (error) {
            console.error("Chat error:", error);
            setMessages(prev => [...prev, {
                id: Date.now().toString() + "-err",
                role: 'assistant',
                content: "عذراً، حدث خطأ أثناء الاتصال. يرجى المحاولة مرة أخرى."
            }]);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="h-full flex flex-col bg-[#03131F] text-white overflow-hidden">
            <div className="p-4 border-b border-[#1a2332] flex items-center justify-between shadow-sm z-10 shrink-0">
                {/* <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-indigo-400" />
                    <h2 className="text-sm font-semibold tracking-wide">AI Assistant</h2>
                </div> */}
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar space-y-4">
                {/* Intro bubble */}
                <div className="bg-indigo-500/10 border border-indigo-500/20 p-4 rounded-xl text-xs text-indigo-100/80 leading-relaxed shadow-sm">
                    مرحباً! أنا المساعد الذكي الخاص بك. يمكنني مساعدتك في:
                    <ul className="list-disc list-inside mt-2 space-y-1 text-indigo-200/70">
                        <li>تحسين وتنسيق السكربت الخاص بك</li>
                        <li>اكتشاف الأخطاء وتصحيحها من فيديوهاتك المرفوعة</li>
                        <li>تقديم أفكار إبداعية للمشروع بناءً على الهدف</li>
                    </ul>
                </div>
                
                {/* Dynamic Context Overview */}
                {(project?.description || videoTrackItems.some(i => i.transcript)) && (
                    <div className="bg-[#161b22] border border-[#21262d] p-3 rounded-lg flex flex-col gap-1.5 opacity-80">
                        <span className="text-[10px] text-gray-500 uppercase font-bold tracking-wider flex items-center gap-1">
                            <Bot className="w-3 h-3" /> السياق المقروء تلقائياً
                        </span>
                        {project?.description && (
                            <p className="text-[11px] text-gray-400 line-clamp-2">رؤية المشروع متوفرة.</p>
                        )}
                        {videoTrackItems.some(i => i.transcript) && (
                            <p className="text-[11px] text-gray-400 line-clamp-2">تفريغ الفيديوهات (الترانسكريبت) متاح لتحليله.</p>
                        )}
                    </div>
                )}

                {/* Chat Messages */}
                {messages.map(msg => (
                    <div key={msg.id} className={`flex gap-3 text-sm ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${msg.role === 'assistant' ? 'bg-indigo-500/20 text-indigo-400' : 'bg-gray-700 text-gray-300'}`}>
                            {msg.role === 'assistant' ? <Bot className="w-4 h-4" /> : <User className="w-4 h-4" />}
                        </div>
                        <div className={`p-3 rounded-2xl max-w-[85%] leading-relaxed whitespace-pre-wrap ${msg.role === 'user' ? 'bg-indigo-600 text-white rounded-tr-sm' : 'bg-[#03131F] text-gray-200 border border-[#2a3441] rounded-tl-sm'}`}>
                            {msg.content}
                        </div>
                    </div>
                ))}

                {isLoading && (
                    <div className="flex gap-3 text-sm">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-indigo-500/20 text-indigo-400">
                            <Loader2 className="w-4 h-4 animate-spin" />
                        </div>
                        <div className="p-3 bg-[#1e2532] border border-[#2a3441] rounded-2xl rounded-tl-sm flex items-center gap-2 text-xs text-gray-400">
                            جاري التفكير...
                        </div>
                    </div>
                )}
                
                <div ref={messagesEndRef} />
            </div>

            {/* Input area */}
            <div className="p-3 border-t border-[#1a2332] shrink-0 bg-[#0d11103131F7]">
                <div className="relative">
                    <input
                        type="text"
                        value={inputValue}
                        onChange={(e) => setInputValue(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                        placeholder="اسأل الذكاء الاصطناعي عن الفيديوهات المرفوعة..."
                        className="w-full bg-[#161b22] border border-[#30363d] rounded-lg pl-4 pr-12 py-3 text-sm focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-600"
                    />
                    <button 
                        onClick={handleSend}
                        disabled={isLoading || !inputValue.trim()}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-indigo-400 hover:text-indigo-300 hover:bg-indigo-500/10 rounded-md transition-colors disabled:opacity-50 disabled:hover:bg-transparent"
                    >
                        <Send className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default AIAssistantPanel;

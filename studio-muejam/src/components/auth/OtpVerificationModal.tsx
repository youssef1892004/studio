'use client'
import React, { useState, useEffect, useContext } from 'react'
import { AuthContext } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import { motion, AnimatePresence } from 'framer-motion'
import { X, LoaderCircle, AlertCircle } from 'lucide-react'

interface Props {
    isOpen: boolean;
    onClose: () => void;
    email: string;
}

export function OtpVerificationModal({ isOpen, onClose, email }: Props) {
    const authContext = useContext(AuthContext)
    const [isLoading, setIsLoading] = useState(false)
    const [otp, setOtp] = useState('')
    const [resendCooldown, setResendCooldown] = useState(0)

    useEffect(() => {
        if (isOpen && resendCooldown === 0) {
            // Auto send OTP on first open if we haven't recently
            handleResendOtp(true);
        }
    }, [isOpen])

    useEffect(() => {
        if (resendCooldown > 0) {
            const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000);
            return () => clearTimeout(timer);
        }
    }, [resendCooldown])

    const handleResendOtp = async (silent = false) => {
        if (resendCooldown > 0) return;
        if (!silent) setIsLoading(true);
        try {
            const otpRes = await fetch('/api/send-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email }),
            });
            const data = await otpRes.json();
            if (!otpRes.ok) throw new Error(data.message || 'فشل إرسال الكود.');
            if (!silent) toast.success('تم إرسال الكود بنجاح!');
            setResendCooldown(60);
        } catch (err: any) {
            if (!silent) toast.error(err.message || 'حدث خطأ أثناء إرسال الكود.');
        } finally {
            if (!silent) setIsLoading(false);
        }
    }

    const handleOtpSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setIsLoading(true)
        try {
            const res = await fetch('/api/verify-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ input: { email, otp } })
            });

            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.message || 'الكود غير صحيح.');
            }

            toast.success("تم تفعيل حسابك بنجاح!");
            
            // Update the User context instantly so the banner disappears without reload
            if (authContext?.user) {
                if (authContext.updateUser) {
                    authContext.updateUser({ emailVerified: true });
                } else {
                    const updatedUser = { ...authContext.user, emailVerified: true };
                    localStorage.setItem('user', JSON.stringify(updatedUser));
                }
                onClose();
            }

        } catch (err: any) {
            toast.error(err.message || 'فشل التحقق من الكود.');
        } finally {
            setIsLoading(false)
        }
    }

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" dir="rtl">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                    />
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                        className="relative w-full max-w-md rounded-2xl shadow-2xl overflow-hidden border border-[#334155] bg-[#020617]"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="p-6 border-b border-[#1E293B] flex items-center justify-between">
                            <h2 className="text-xl font-bold flex items-center gap-2 text-slate-100">
                                توثيق الحساب
                            </h2>
                            <button onClick={onClose} className="text-slate-400 hover:text-slate-100 transition-colors">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleOtpSubmit} className="p-6 space-y-6">
                            <div className="text-center space-y-2 mb-6">
                                <div className="w-16 h-16 bg-[#00A6FB]/20 text-[#00A6FB] rounded-full flex items-center justify-center mx-auto mb-4">
                                    <AlertCircle className="w-8 h-8" />
                                </div>
                                <h3 className="text-2xl font-bold text-slate-100">تحقق من بريدك</h3>
                                <p className="text-sm text-slate-400">أدخل الكود المكون من 6 أرقام المرسل إلى <b className="text-[#00A6FB] block mt-1">{email}</b></p>
                            </div>

                            <div className="space-y-4">
                                <input
                                    type="text"
                                    value={otp}
                                    onChange={(e) => setOtp(e.target.value)}
                                    placeholder="123456"
                                    required
                                    className="w-full px-4 py-4 text-center text-2xl tracking-[0.5em] font-bold bg-[#0f172a] border border-[#334155] rounded-xl text-slate-100 focus:ring-2 focus:ring-[#00A6FB]/50 focus:border-[#00A6FB] outline-none transition-all"
                                />

                                <button
                                    type="submit"
                                    disabled={isLoading || otp.length < 5}
                                    className="w-full py-4 rounded-xl bg-[#00A6FB] text-white font-bold hover:bg-[#0095e0] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg"
                                >
                                    {isLoading ? <LoaderCircle className="w-5 h-5 animate-spin" /> : "تأكيد الكود"}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleResendOtp(false)}
                                    disabled={isLoading || resendCooldown > 0}
                                    className="w-full py-3 rounded-xl border border-[#334155] text-slate-300 font-bold hover:bg-[#1E293B] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                                >
                                    {resendCooldown > 0 ? `إعادة إرسال الكود (${resendCooldown}ث)` : "إعادة إرسال الكود"}
                                </button>
                            </div>
                        </form>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    )
}

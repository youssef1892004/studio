// 'use client'
// import React, { useState, useContext, useEffect } from 'react'
// import { FaEye, FaEyeSlash } from 'react-icons/fa'
// import Link from 'next/link'
// import { useRouter } from 'next/navigation'
// import { AuthContext } from '../../contexts/AuthContext'
// import toast from 'react-hot-toast'
// import posthog from 'posthog-js'
// import { useLanguage } from '@/contexts/LanguageContext'


// type AuthMode = "login" | "signup"

// interface AuthFormProps {
//     mode: AuthMode
// }

// interface InputProps {
//     label: string
//     value: string
//     onChange: (val: string) => void
//     type?: string
//     placeholder?: string
//     required?: boolean
// }

// const GenericInput = ({ label, value, onChange, type = "text", placeholder, required = false }: InputProps) => {
//     return (
//         <div className="space-y-2">
//             <label className="block font-bold text-lg">{label}</label>
//             <input
//                 type={type}
//                 value={value}
//                 onChange={(e) => onChange(e.target.value)}
//                 placeholder={placeholder}
//                 required={required}
//                 className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 focus:outline-none focus:ring-2 focus:ring-[#082D47] dark:focus:ring-[#306C96] bg-white/80 backdrop-blur-sm transition-all text-[#0f2d44]"
//             />
//         </div>
//     )
// }

// const PasswordInput = ({ label, value, onChange }: { label: string, value: string, onChange: (val: string) => void }) => {
//     const [show, setShow] = useState(false)

//     return (
//         <div className="space-y-2">
//             <label className="block font-bold text-lg">{label}</label>
//             <div className="relative">
//                 <input
//                     type={show ? 'text' : 'password'}
//                     value={value}
//                     onChange={(e) => onChange(e.target.value)}
//                     placeholder={`Enter your ${label.toLowerCase()}`}
//                     className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 focus:outline-none focus:ring-2 focus:ring-[#082D47] dark:focus:ring-[#306C96] bg-white/80 backdrop-blur-sm transition-all text-[#0f2d44]"
//                 />
//                 <button
//                     type="button"
//                     onClick={() => setShow(!show)}
//                     className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-700"
//                 >
//                     {show ? <FaEyeSlash size={20} /> : <FaEye size={20} />}
//                 </button>
//             </div>
//         </div>
//     )
// }

// const AuthForm = ({ mode }: AuthFormProps) => {
//     const isSignup = mode === "signup"
//     const router = useRouter()

//     // Auth Logic State
//     const authContext = useContext(AuthContext)
//     const [isLoading, setIsLoading] = useState(false)

//     // Form State
//     const [email, setEmail] = useState('')
//     const [password, setPassword] = useState('')
//     const [confirmPassword, setConfirmPassword] = useState('')
//     const [rememberMe, setRememberMe] = useState(false) // Remember Me State

//     // Extra fields for Signup (Required by backend)
//     const [displayName, setDisplayName] = useState('')
//     const [phoneNumber, setPhoneNumber] = useState('')

//     // OTP State
//     const [step, setStep] = useState<'form' | 'otp'>('form')
//     const [otp, setOtp] = useState('')
//     const [resendCooldown, setResendCooldown] = useState(0)

//     const { t , locale }=useLanguage();


//     useEffect(() => {
//         if (resendCooldown > 0) {
//             const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000);
//             return () => clearTimeout(timer);
//         }
//     }, [resendCooldown])

//     const handleResendOtp = async () => {
//         if (resendCooldown > 0) return;
//         setIsLoading(true);
//         try {
//             const otpRes = await fetch('/api/send-otp', {
//                 method: 'POST',
//                 headers: { 'Content-Type': 'application/json' },
//                 body: JSON.stringify({ email }),
//             });
//             const data = await otpRes.json();
//             if (!otpRes.ok) throw new Error(data.message || 'فشل إرسال الكود.');
//             toast.success('تم إعادة إرسال الكود بنجاح!');
//             setResendCooldown(60);
//         } catch (err: any) {
//             toast.error(err.message || 'حدث خطأ أثناء إعادة إرسال الكود.');
//         } finally {
//             setIsLoading(false);
//         }
//     }

//     const handleSubmit = async (e: React.FormEvent) => {
//         e.preventDefault()
//         setIsLoading(true)

//         try {
//             if (isSignup) {
//                 if (password !== confirmPassword) {
//                     toast.error('كلمتا المرور غير متطابقتين.');
//                     setIsLoading(false);
//                     return;
//                 }

//                 const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[a-zA-Z\d\w\W]{8,}$/;
//                 if (!passwordRegex.test(password)) {
//                     toast.error('يجب أن تحتوي كلمة المرور على 8 أحرف على الأقل، وحرف كبير وصغير ورقم.');
//                     setIsLoading(false);
//                     return;
//                 }

//                 // ... signup logic ...
//                 // ...
//                 const response = await fetch('/api/register', {
//                     method: 'POST',
//                     headers: { 'Content-Type': 'application/json' },
//                     body: JSON.stringify({ displayName, email, password, phoneNumber }),
//                 });

//                 const data = await response.json();

//                 if (!response.ok) {
//                     throw new Error(data.message || 'Registration failed.');
//                 }

//                 // Call Send OTP endpoint
//                 const otpRes = await fetch('/api/send-otp', {
//                     method: 'POST',
//                     headers: { 'Content-Type': 'application/json' },
//                     body: JSON.stringify({ email }),
//                 });

//                 if (!otpRes.ok) {
//                     throw new Error('فشل إرسال كود التفعيل.');
//                 }

//                 toast.success('تم إنشاء الحساب! تم إرسال كود التفعيل لبريدك.');
//                 setStep('otp');
//             } else {
//                 // Login Logic
//                 if (!authContext) {
//                     throw new Error('AuthContext not available');
//                 }
//                 await authContext.login(email, password, rememberMe); // Pass rememberMe
//                 posthog.capture('user_logged_in', { email });
//                 toast.success('Logged in successfully!');
//                 window.location.href = '/projects';
//             }
//         } catch (err: any) {
//             toast.error(err.message || 'An unexpected error occurred.');
//         } finally {
//             setIsLoading(false)
//         }
//     }

//     const handleOtpSubmit = async (e: React.FormEvent) => {
//         e.preventDefault()
//         setIsLoading(true)
//         try {
//             const res = await fetch('/api/verify-otp', {
//                 method: 'POST',
//                 headers: { 'Content-Type': 'application/json' },
//                 body: JSON.stringify({ input: { email, otp } })
//             });

//             const data = await res.json();
//             if (!res.ok || !data.success) {
//                 throw new Error(data.message || 'الكود غير صحيح.');
//             }

//             toast.success("تم تفعيل حسابك بنجاح! جاري تسجيل الدخول...");
//             posthog.identify(email, { email });
//             posthog.capture('user_signed_up', { email });

//             if (authContext) {
//                 await authContext.login(email, password, false);
//                 window.location.href = '/projects';
//             } else {
//                 router.push('/login');
//             }

//         } catch (err: any) {
//             toast.error(err.message || 'فشل التحقق من الكود.');
//         } finally {
//             setIsLoading(false)
//         }
//     }

//     if (step === 'otp') {
//         return (
//             <div className="flex flex-col space-y-6 animate-in fade-in zoom-in duration-300">
//                 <div className="text-center space-y-2">
//                     <h3 className="text-2xl font-bold">التحقق من البريد</h3>
//                     <p className="text-sm opacity-80">أدخل الكود المكون من 6 أرقام المرسل إلى {email}</p>
//                 </div>
//                 <form className="space-y-5" onSubmit={handleOtpSubmit}>
//                     <GenericInput
//                         label="OTP Code"
//                         value={otp}
//                         onChange={setOtp}
//                         placeholder="123456"
//                         required
//                     />
//                     <div className="pt-4 space-y-4 flex flex-col gap-2 text-center">
//                         <button
//                             type="submit"
//                             disabled={isLoading}
//                             className="w-full bg-[#082D47] border border-white text-white font-bold py-4 rounded-xl hover:bg-[#082D47B2] transition-colors shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
//                         >
//                             {isLoading ? "جاري التحقق..." : "تأكيد الكود"}
//                         </button>
//                         <button
//                             type="button"
//                             onClick={handleResendOtp}
//                             disabled={isLoading || resendCooldown > 0}
//                             className="w-full border-2 border-[#082D47] text-[#082D47] dark:border-[#306C96] dark:text-[#306C96] font-bold py-3 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
//                         >
//                             {resendCooldown > 0 ? `إعادة إرسال الكود (${resendCooldown}ث)` : "إعادة إرسال الكود"}
//                         </button>
//                     </div>
//                 </form>
//             </div>
//         )
//     }

//     return (
//         <>
//             <form className="space-y-5" onSubmit={handleSubmit}>

//                 {/* Extra Fields for Signup */}
//                 {isSignup && (
//                     <>
//                         <GenericInput
//                             label="Full Name"
//                             value={displayName}
//                             onChange={setDisplayName}
//                             placeholder="John Doe"
//                             required
//                         />
//                         <GenericInput
//                             label="Phone Number"
//                             value={phoneNumber}
//                             onChange={setPhoneNumber}
//                             placeholder="+1234567890"
//                             required
//                         />
//                     </>
//                 )}

//                 {/* Email Field */}
//                 <GenericInput
//                     label="Email"
//                     value={email}
//                     onChange={setEmail}
//                     type="email"
//                     placeholder="Enter your email"
//                     required
//                 />

//                 {/* Password & Confirm Password Fields */}
//                 <PasswordInput label="Password" value={password} onChange={setPassword} />
//                 {isSignup && (
//                     <PasswordInput
//                         label="Confirm Password"
//                         value={confirmPassword}
//                         onChange={setConfirmPassword}
//                     />
//                 )}

//                 {/* Remember Me + Forgot Password (Login Only) */}
//                 {!isSignup && (
//                     <div className="flex items-center justify-between text-sm">
//                         {/* Remember Me */}
//                         <label className="flex items-center gap-2 cursor-pointer">
//                             <input
//                                 type="checkbox"
//                                 className="w-4 h-4 accent-[#082D47]"
//                                 checked={rememberMe}
//                                 onChange={(e) => setRememberMe(e.target.checked)}
//                             />
//                             Remember me
//                         </label>

//                         {/* Forgot Password */}
//                         <Link href="/forgot-password" className="text-[#082D47] dark:text-[#306C96] font-semibold hover:underline">
//                             Forgot password?
//                         </Link>
//                     </div>
//                 )}

//                 {/* Action Buttons */}
//                 <div className="pt-4 space-y-4 flex flex-col gap-2 text-center">
//                     <button
//                         type="submit"
//                         disabled={isLoading}
//                         className="w-full bg-[#082D47] border border-white text-white font-bold py-4 rounded-xl hover:bg-[#082D47B2] transition-colors shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
//                     >
//                         {isLoading ? "Processing..." : (isSignup ? "Sign up" : "Login")}
//                     </button>
//                 </div>
//             </form>

//             <div className="mt-8 text-center text-sm">
//                 {isSignup ? (
//                     <>
//                         Already have an account?{" "}
//                         <Link href="/login" className="font-bold hover:underline">Login</Link>
//                     </>
//                 ) : (
//                     <>
//                         Don’t have an account?{" "}
//                         <Link href="/register" className="font-bold hover:underline">Sign up</Link>
//                     </>
//                 )}
//             </div>
//         </>
//     )
// }

// export default AuthForm


'use client'
import React, { useState, useContext, useEffect } from 'react'
import { FaEye, FaEyeSlash } from 'react-icons/fa'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AuthContext } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import posthog from 'posthog-js'
import { useLanguage } from '@/contexts/LanguageContext'

type AuthMode = "login" | "signup"

interface AuthFormProps {
    mode: AuthMode
}

interface InputProps {
    label: string
    value: string
    onChange: (val: string) => void
    type?: string
    placeholder?: string
    required?: boolean
}

const GenericInput = ({ label, value, onChange, type = "text", placeholder, required = false }: InputProps) => {
    return (
        <div className="space-y-2">
            <label className="block font-bold text-lg">{label}</label>
            <input
                type={type}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                required={required}
                className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 focus:outline-none focus:ring-2 focus:ring-[#082D47] dark:focus:ring-[#306C96] bg-white/80 backdrop-blur-sm transition-all text-[#0f2d44]"
            />
        </div>
    )
}

const PasswordInput = ({
    label,
    value,
    onChange,
    placeholder
}: {
    label: string,
    value: string,
    onChange: (val: string) => void,
    placeholder: string
}) => {

    const [show, setShow] = useState(false)
    const { locale } = useLanguage()
    
    return (
        <div className="space-y-2">
            <label className="block font-bold text-lg">{label}</label>

            <div className="relative">
                <input
                    type={show ? 'text' : 'password'}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                    className={`w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 focus:outline-none focus:ring-2 focus:ring-[#082D47] dark:focus:ring-[#306C96] bg-white/80 backdrop-blur-sm transition-all text-[#0f2d44] ${locale === "ar" ?"ps-10 pe-4" : "ps-4 pe-10"}`}
                />

                <button
                    type="button"
                    onClick={() => setShow(!show)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-700"
                >
                    {show ? <FaEyeSlash size={20} /> : <FaEye size={20} />}
                </button>
            </div>
        </div>
    )
}

const AuthForm = ({ mode }: AuthFormProps) => {

    const isSignup = mode === "signup"
    const router = useRouter()

    const authContext = useContext(AuthContext)

    const [isLoading, setIsLoading] = useState(false)

    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')
    const [rememberMe, setRememberMe] = useState(false)

    const [displayName, setDisplayName] = useState('')
    const [phoneNumber, setPhoneNumber] = useState('')

    const [step, setStep] = useState<'form' | 'otp'>('form')
    const [otp, setOtp] = useState('')
    const [resendCooldown, setResendCooldown] = useState(0)

    const { t , locale } = useLanguage()

    useEffect(() => {
        if (resendCooldown > 0) {
            const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000)
            return () => clearTimeout(timer)
        }
    }, [resendCooldown])

    const handleResendOtp = async () => {

        if (resendCooldown > 0) return

        setIsLoading(true)

        try {

            const otpRes = await fetch('/api/send-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email }),
            })

            const data = await otpRes.json()

            if (!otpRes.ok) {
                throw new Error(data.message || t.auth.errors.otpResendFailed)
            }

            toast.success(t.auth.messages.otpResent)

            setResendCooldown(60)

        } catch (err: any) {

            toast.error(err.message || t.auth.errors.otpResendError)

        } finally {
            setIsLoading(false)
        }
    }

    const handleSubmit = async (e: React.FormEvent) => {

        e.preventDefault()

        setIsLoading(true)

        try {

            if (isSignup) {

                if (password !== confirmPassword) {

                    toast.error(t.auth.errors.passwordMismatch)

                    setIsLoading(false)

                    return
                }

                const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[a-zA-Z\d\w\W]{8,}$/

                if (!passwordRegex.test(password)) {

                    toast.error(t.auth.errors.passwordWeak)

                    setIsLoading(false)

                    return
                }

                const response = await fetch('/api/register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        displayName,
                        email,
                        password,
                        phoneNumber
                    }),
                })

                const data = await response.json()

                if (!response.ok) {
                    throw new Error(data.message || t.auth.errors.registerFailed)
                }

                const otpRes = await fetch('/api/send-otp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email }),
                })

                if (!otpRes.ok) {
                    throw new Error(t.auth.errors.otpSendFailed)
                }

                toast.success(t.auth.messages.accountCreated)

                setStep('otp')

            } else {

                if (!authContext) {
                    throw new Error('AuthContext not available')
                }

                await authContext.login(email, password, rememberMe)

                posthog.capture('user_logged_in', { email })

                toast.success(t.auth.messages.loginSuccess)

                window.location.href = '/projects'
            }

        } catch (err: any) {

            toast.error(err.message || t.auth.errors.unexpected)

        } finally {

            setIsLoading(false)
        }
    }

    const handleOtpSubmit = async (e: React.FormEvent) => {

        e.preventDefault()

        setIsLoading(true)

        try {

            const res = await fetch('/api/verify-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    input: { email, otp }
                })
            })

            const data = await res.json()

            if (!res.ok || !data.success) {
                throw new Error(data.message || t.auth.errors.invalidOtp)
            }

            toast.success(t.auth.messages.accountVerified)

            posthog.identify(email, { email })

            posthog.capture('user_signed_up', { email })

            if (authContext) {

                await authContext.login(email, password, false)

                window.location.href = '/projects'

            } else {

                router.push('/login')
            }

        } catch (err: any) {

            toast.error(err.message || t.auth.errors.otpVerifyFailed)

        } finally {

            setIsLoading(false)
        }
    }

    if (step === 'otp') {

        return (
            <div className="flex flex-col space-y-6 animate-in fade-in zoom-in duration-300">

                <div className="text-center space-y-2">
                    <h3 className="text-2xl font-bold">
                        {t.auth.otp.title}
                    </h3>

                    <p className="text-sm opacity-80">
                        {t.auth.otp.description} {email}
                    </p>
                </div>

                <form className="space-y-5" onSubmit={handleOtpSubmit}>

                    <GenericInput
                        label={t.auth.otp.code}
                        value={otp}
                        onChange={setOtp}
                        placeholder={t.auth.placeholders.otp}
                        required
                    />

                    <div className="pt-4 space-y-4 flex flex-col gap-2 text-center">

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full bg-[#082D47] border border-white text-white font-bold py-4 rounded-xl hover:bg-[#082D47B2] transition-colors shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isLoading
                                ? t.auth.otp.verifying
                                : t.auth.otp.confirm
                            }
                        </button>

                        <button
                            type="button"
                            onClick={handleResendOtp}
                            disabled={isLoading || resendCooldown > 0}
                            className="w-full border-2 border-[#082D47] text-[#082D47] dark:border-[#306C96] dark:text-[#306C96] font-bold py-3 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {resendCooldown > 0
                                ? `${t.auth.otp.resend} (${resendCooldown}s)`
                                : t.auth.otp.resend
                            }
                        </button>

                    </div>
                </form>
            </div>
        )
    }

    return (
        <>
            <form className="space-y-5" onSubmit={handleSubmit}>

                {isSignup && (
                    <>
                        <GenericInput
                            label={t.auth.common.fullName}
                            value={displayName}
                            onChange={setDisplayName}
                            placeholder={t.auth.placeholders.fullName}
                            required
                        />

                        <GenericInput
                            label={t.auth.common.phoneNumber}
                            value={phoneNumber}
                            onChange={setPhoneNumber}
                            placeholder={t.auth.placeholders.phoneNumber}
                            required
                        />
                    </>
                )}

                <GenericInput
                    label={t.auth.common.email}
                    value={email}
                    onChange={setEmail}
                    type="email"
                    placeholder={t.auth.placeholders.email}
                    required
                />

                <PasswordInput
                    label={t.auth.common.password}
                    value={password}
                    onChange={setPassword}
                    placeholder={t.auth.placeholders.password}
                />

                {isSignup && (
                    <PasswordInput
                        label={t.auth.common.confirmPassword}
                        value={confirmPassword}
                        onChange={setConfirmPassword}
                        placeholder={t.auth.placeholders.confirmPassword}
                    />
                )}

                {!isSignup && (
                    <div className="flex items-center justify-between text-sm">

                        <label className="flex items-center gap-2 cursor-pointer">

                            <input
                                type="checkbox"
                                className="w-4 h-4 accent-[#082D47]"
                                checked={rememberMe}
                                onChange={(e) => setRememberMe(e.target.checked)}
                            />

                            {t.auth.common.rememberMe}

                        </label>

                        <Link
                            href="/forgot-password"
                            className="text-[#082D47] dark:text-[#306C96] font-semibold hover:underline"
                        >
                            {t.auth.common.forgotPassword}
                        </Link>
                    </div>
                )}

                <div className="pt-4 space-y-4 flex flex-col gap-2 text-center">

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full bg-[#082D47] border border-white text-white font-bold py-4 rounded-xl hover:bg-[#082D47B2] transition-colors shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isLoading
                            ? t.auth.processing
                            : (isSignup
                                ? t.auth.common.signup
                                : t.auth.common.login
                            )
                        }
                    </button>

                </div>
            </form>

            <div className="mt-8 text-center text-sm">

                {isSignup ? (
                    <>
                        {t.auth.switch.alreadyHaveAccount}{" "}

                        <Link
                            href="/login"
                            className="font-bold hover:underline"
                        >
                            {t.auth.common.login}
                        </Link>
                    </>
                ) : (
                    <>
                        {t.auth.switch.dontHaveAccount}{" "}

                        <Link
                            href="/register"
                            className="font-bold hover:underline"
                        >
                            {t.auth.common.signup}
                        </Link>
                    </>
                )}

            </div>
        </>
    )
}

export default AuthForm
'use client';
import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import SupportAndRefundNotice from '@/components/payments/SupportAndRefundNotice';
import { useAuth } from '@/contexts/AuthContext';
import { 
  User as UserIcon, 
  Settings, 
  CreditCard, 
  LogOut, 
  Camera, 
  Lock,
  Loader2,
  AlertCircle,
  ShieldCheck,
  Zap,
  ChevronLeft
} from 'lucide-react';
import { OtpVerificationModal } from '@/components/auth/OtpVerificationModal';
import toast from 'react-hot-toast';
import { useLanguage } from '@/contexts/LanguageContext';

export default function ProfilePage() {
  const { user, subscription, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'subscription'>('profile');
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const {t, locale} = useLanguage()

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFAFA] dark:bg-[#030712]">
        <div className="flex flex-col items-center gap-4">
          <div className="w-16 h-16 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
          <p className="text-muted-foreground font-medium animate-pulse text-sm">{t.profile.loading}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#030712] text-foreground font-sans relative selection:bg-primary/30 z-0 overflow-hidden">
      {/* Premium Background Blurs */}
      <div className="absolute top-[-10%] right-[-5%] -z-10 w-[600px] h-[600px] bg-primary/10 dark:bg-primary/5 rounded-full blur-[140px] mix-blend-screen pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-10%] -z-10 w-[500px] h-[500px] bg-blue-500/10 dark:bg-blue-600/5 rounded-full blur-[120px] mix-blend-screen pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 py-12 lg:py-20 lg:px-8">
        
        {/* Page Header */}
        <div className="mb-12 text-center lg:text-right animate-in fade-in slide-in-from-top-6 duration-700">
          <h1 className="text-4xl lg:text-5xl font-black tracking-tight mb-3 text-gray-900 dark:text-white">
            <span className="bg-clip-text text-transparent bg-gradient-to-l from-primary to-blue-500">{t.profile.title}</span> {t.profile.subtitle}
          </h1>
          <p className="text-muted-foreground text-lg max-w-2xl lg:ml-auto select-none">
            {t.profile.description}
          </p>
        </div>

        {/* Verification Banner */}
        {!user.emailVerified && (
          <div className="bg-gradient-to-l from-orange-500/10 to-red-500/10 dark:from-orange-500/5 dark:to-red-500/5 backdrop-blur-md border border-orange-500/20 rounded-3xl mb-10 p-6 flex flex-col sm:flex-row items-center justify-between shadow-xl shadow-orange-500/5 animate-in fade-in zoom-in-95 duration-500">
            <div className="flex items-center gap-4 mb-5 sm:mb-0">
                <div className="p-3 bg-orange-500/20 text-orange-600 dark:text-orange-400 rounded-2xl shrink-0">
                  <AlertCircle className="w-7 h-7" />
                </div>
                <div>
                  <h4 className="text-orange-800 dark:text-orange-200 font-bold text-lg">حسابك غير موثق!</h4>
                  <p className="text-orange-700/80 dark:text-orange-300/80 text-sm font-medium mt-1">يرجى توثيق بريدك الإلكتروني لضمان أمان حسابك ومنع إيقافه.</p>
                </div>
            </div>
            <button 
                onClick={() => setIsVerifyModalOpen(true)}
                className="w-full sm:w-auto px-8 py-3.5 bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white text-sm font-bold rounded-2xl transition-all shadow-lg shadow-orange-500/25 active:scale-95 whitespace-nowrap"
            >
                توثيق الحساب الآن
            </button>
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-8 lg:gap-10">
          
          {/* Sidebar */}
          <div className="lg:w-[320px] shrink-0">
            <div className="bg-white/70 dark:bg-zinc-900/40 backdrop-blur-2xl rounded-[2rem] shadow-2xl shadow-gray-200/40 dark:shadow-black/40 border border-white/50 dark:border-zinc-800/50 overflow-hidden sticky top-32 animate-in fade-in slide-in-from-right-8 duration-700">
              
              {/* Profile Card */}
              <div className="p-8 text-center border-b border-gray-100/50 dark:border-zinc-800/50 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                
                <div className="w-28 h-28 mx-auto bg-gradient-to-br from-primary/20 to-blue-500/20 rounded-[2rem] flex items-center justify-center p-1.5 mb-5 relative shadow-inner rotate-3 hover:rotate-0 transition-transform duration-500">
                  <div className="w-full h-full bg-white dark:bg-zinc-900 rounded-[1.8rem] flex items-center justify-center overflow-hidden shadow-md">
                     {user.avatarUrl ? (
                        <img src={user.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                     ) : (
                        <UserIcon className="w-12 h-12 text-primary/70" />
                     )}
                  </div>
                </div>
                
                <h3 className="font-extrabold text-2xl text-gray-900 dark:text-white capitalize">{user.displayName || "مستخدم جديد"}</h3>
                <p className="text-sm font-semibold text-gray-500 dark:text-gray-400 mt-1">{user.email}</p>

                {user.roles && user.roles.length > 0 && (
                  <div className="mt-4 flex justify-center gap-2 flex-wrap relative z-10">
                    {Array.from(new Set(user.roles)).map((role: unknown) => (
                      <span key={role as string} className={`px-3 py-1 text-xs font-bold rounded-xl border ${role === 'admin' ? 'bg-red-500/10 text-red-600 border-red-500/20 dark:text-red-400' : 'bg-primary/10 text-primary border-primary/20'} flex items-center gap-1.5 backdrop-blur-sm`}>
                        {role === 'admin' && <ShieldCheck className="w-3.5 h-3.5" />}
                        {role === 'admin' ? 'مدير النظام' : role === 'user' ? 'مستخدم قياسي' : (role as string)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              
              {/* Navigation */}
              <div className="p-4 space-y-1.5">
                {[
                  { id: 'profile', icon: Settings, label: t.profile.tabs.profile, desc: t.profile.tabs.profileDesc },
                  { id: 'security', icon: Lock, label: t.profile.tabs.security, desc: t.profile.tabs.securityDesc },
                  { id: 'subscription', icon: CreditCard, label: t.profile.tabs.subscription, desc: t.profile.tabs.subscriptionDesc },
                ].map((item) => (
                  <button 
                    key={item.id}
                    onClick={() => setActiveTab(item.id as any)}
                    className={`w-full flex items-center gap-4 px-5 py-4 rounded-2xl transition-all duration-300 relative overflow-hidden ${
                      activeTab === item.id 
                        ? 'bg-primary/10 dark:bg-primary/20 text-primary shadow-sm border border-primary/10' 
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100/50 dark:hover:bg-zinc-800/50 hover:text-gray-900 dark:hover:text-white border border-transparent'
                    }`}
                  >
                    <div className={`p-2 rounded-xl transition-colors ${activeTab === item.id ? 'bg-white dark:bg-primary/20 shadow-sm' : 'bg-gray-100 dark:bg-zinc-800'}`}>
                       <item.icon className={`w-5 h-5 ${activeTab === item.id ? 'text-primary' : ''}`} />
                    </div>
                    <div className={` ${locale === 'ar' ? 'text-right' : 'text-left'}`}>
                      <div className="font-bold text-sm">{item.label}</div>
                      <div className="text-[11px] opacity-70 mt-0.5">{item.desc}</div>
                    </div>
                    {activeTab === item.id && (
                       <ChevronLeft className={`w-5 h-5 absolute  opacity-50 ${locale === 'ar' ? 'left-4' : 'right-4'}`} />
                    )}
                  </button>
                ))}
              </div>

              <div className="p-4 border-t border-gray-100/50 dark:border-zinc-800/50">
                <button 
                  onClick={logout}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-100 dark:border-red-500/10 transition-all font-bold text-sm shadow-sm active:scale-95"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t.profile.logout}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Main Content Area */}
          <div className="flex-1">
            <div className="bg-white/70 dark:bg-zinc-900/40 backdrop-blur-2xl rounded-[2rem] shadow-2xl shadow-gray-200/40 dark:shadow-black/40 border border-white/50 dark:border-zinc-800/50 p-8 lg:p-12 min-h-[600px] relative overflow-hidden animate-in fade-in slide-in-from-bottom-8 duration-700 delay-100">
              
              {/* Inner Decorative Gradients */}
              <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-[80px] pointer-events-none" />
              
              <div className="relative z-10">
                {activeTab === 'profile' && <ProfileSettingsTab user={user} />}
                {activeTab === 'security' && <SecuritySettingsTab />}
                {activeTab === 'subscription' && <SubscriptionSettingsTab subscription={subscription} />}
              </div>

            </div>
          </div>

        </div>
      </div>

      <OtpVerificationModal 
          isOpen={isVerifyModalOpen} 
          onClose={() => setIsVerifyModalOpen(false)} 
          email={user.email} 
      />
    </div>
  );
}

// ------ TABS COMPONENTS ------

function ProfileSettingsTab({ user }: { user: any }) {
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [phoneNumber, setPhoneNumber] = useState(user.phoneNumber || ''); 
  const [isUpdating, setIsUpdating] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [avatarPreview, setAvatarPreview] = useState(user.avatarUrl || '');

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    if (file.size > 2 * 1024 * 1024) {
      toast.error('حجم الصورة كبير جداً، الحد الأقصى 2 ميجابايت.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      const base64 = event.target?.result as string;
      setAvatarPreview(base64); 
      
      try {
        const res = await fetch('/api/profile/upload-avatar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ avatarBase64: base64 })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        toast.success('تم تحديث الصورة الشخصية ببراعة!');
        user.avatarUrl = base64; 
      } catch (err: any) {
        toast.error(err.message || 'فشل رفع الصورة');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdating(true);
    try {
      const res = await fetch('/api/profile/update-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName, phoneNumber })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast.success("تم تحديث هويتك بنجاح!");
      user.displayName = displayName;
      user.phoneNumber = phoneNumber;
    } catch (err: any) {
      toast.error(err.message || 'حدث خطأ غير متوقع');
    } finally {
      setIsUpdating(false);
    }
  };

  const {t} = useLanguage();
  return (
    <div className="animate-in fade-in zoom-in-95 duration-500">
      <h2 className="text-3xl font-black mb-2 text-gray-900 dark:text-white">{t.profile.profileTab.title}</h2>
      <p className="text-gray-500 dark:text-gray-400 mb-8 font-medium">{t.profile.profileTab.desc}</p>
      
      {/* Avatar Section */}
      <div className="flex flex-col sm:flex-row items-center gap-6 mb-10 p-6 bg-white dark:bg-zinc-900/50 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm">
        <input 
          type="file" 
          accept="image/*" 
          ref={fileInputRef} 
          onChange={handleAvatarUpload} 
          className="hidden" 
        />
        <div 
           className="w-24 h-24 bg-gradient-to-br from-primary/10 to-blue-500/10 rounded-[2rem] flex items-center justify-center text-primary relative group overflow-hidden border border-primary/20 shrink-0 shadow-inner cursor-pointer hover:shadow-primary/20 transition-all duration-300"
           onClick={() => fileInputRef.current?.click()}
        >
           {avatarPreview ? (
             <img src={avatarPreview} alt="Avatar" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
           ) : (
             <UserIcon className="w-10 h-10 transition-transform duration-500 group-hover:scale-110" />
           )}
           <div className="absolute inset-0 bg-black/40 backdrop-blur-sm opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center transition-all duration-300 rounded-[2rem]">
             <Camera className="w-6 h-6 text-white mb-1" />
             <span className="text-[10px] font-bold text-white uppercase tracking-wider">{t.profile.profileTab.cam}</span>
           </div>
        </div>
        <div className="">
          <h3 className="font-bold text-lg text-gray-900 dark:text-white">{t.profile.profileTab.avatarTitle}</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 max-w-sm leading-relaxed">
            {t.profile.profileTab.avatarDesc}
          </p>
          <button 
            onClick={() => fileInputRef.current?.click()}
            className="mt-3 text-sm font-bold text-primary hover:text-blue-600 transition-colors"
          >
            {t.profile.profileTab.browse}
          </button>
        </div>
      </div>

      <form onSubmit={handleUpdate} className="space-y-6 max-w-2xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="text-sm font-bold text-gray-700 dark:text-gray-300 ml-1">{t.profile.profileTab.name}</label>
            <input 
              type="text" 
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="مثال: يوسف عيسى"
              className="w-full px-5 py-4 bg-gray-50/50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800 rounded-2xl focus:ring-4 focus:ring-primary/10 focus:border-primary dark:focus:border-primary outline-none transition-all duration-300 text-gray-900 dark:text-white shadow-sm"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-bold text-gray-700 dark:text-gray-300 ml-1">{t.profile.profileTab.phone}</label>
            <input 
              type="tel" 
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="+20 100 000 0000"
              className="w-full px-5 py-4 bg-gray-50/50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800 rounded-2xl focus:ring-4 focus:ring-primary/10 focus:border-primary dark:focus:border-primary outline-none transition-all duration-300 text-gray-900 dark:text-white shadow-sm text-left"
              dir="ltr"
            />
          </div>
        </div>

        <div className="space-y-2 pt-2">
          <label className="text-sm font-bold text-gray-500 dark:text-gray-400 ml-1 flex items-center justify-between">
            <span>{t.profile.profileTab.email}</span>
            <span className="text-[10px] bg-gray-200 text-gray-600 dark:bg-zinc-800 dark:text-gray-400 px-2 py-0.5 rounded-md">{t.profile.profileTab.emailLocked}</span>
          </label>
          <div className="relative">
            <input 
              type="email" 
              value={user.email}
              readOnly
              className="w-full px-12 py-4 bg-gray-100/50 dark:bg-zinc-900/80 border border-gray-200/50 dark:border-zinc-800 rounded-2xl text-gray-500 outline-none cursor-not-allowed shadow-none"
              dir="ltr"
            />
            {user.emailVerified && (
              <ShieldCheck className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-emerald-500" />
            )}
          </div>
        </div>
        
        <div className="pt-6">
          <button 
            disabled={isUpdating}
            className="w-full sm:w-auto px-10 relative group overflow-hidden bg-primary text-primary-foreground py-4 rounded-2xl font-bold shadow-[0_0_40px_-10px_rgba(var(--primary),0.5)] hover:shadow-[0_0_60px_-15px_rgba(var(--primary),0.7)] transition-all duration-300 active:scale-95 disabled:opacity-70 disabled:pointer-events-none"
          >
            <span className="relative z-10 flex items-center justify-center gap-2">
              {isUpdating && <Loader2 className="w-5 h-5 animate-spin" />}
              {isUpdating ? t.profile.profileTab.saving : t.profile.profileTab.save}
            </span>
            <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-in-out" />
          </button>
        </div>
      </form>
    </div>
  );
}

function SecuritySettingsTab() {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdating(true);
    try {
      const res = await fetch('/api/profile/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldPassword, newPassword })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast.success("تم تأمين حسابك بكلمة المرور الجديدة!");
      setOldPassword('');
      setNewPassword('');
    } catch (err: any) {
      toast.error(err.message || 'فشل تغيير كلمة المرور');
    } finally {
      setIsUpdating(false);
    }
  };

  const {t} = useLanguage();
  return (
    <div className="animate-in fade-in zoom-in-95 duration-500">
      <div className="flex items-center gap-4 mb-2">
        <div className="p-3 bg-red-500/10 text-red-500 rounded-2xl">
          <ShieldCheck className="w-8 h-8" />
        </div>
        <div>
          <h2 className="text-3xl font-black text-gray-900 dark:text-white">{t.profile.securityTab.title}</h2>
          <p className="text-gray-500 dark:text-gray-400 font-medium mt-1">{t.profile.securityTab.desc}</p>
        </div>
      </div>
      
      <div className="h-px w-full bg-gradient-to-r from-transparent via-gray-200 dark:via-zinc-800 to-transparent my-8" />

      <form onSubmit={handleChangePassword} className="space-y-6 max-w-xl">
        <div className="space-y-2">
          <label className="text-sm font-bold text-gray-700 dark:text-gray-300 ml-1">{t.profile.securityTab.current}</label>
          <input 
            type="password" 
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            required
            placeholder="••••••••"
            className="w-full px-5 py-4 bg-gray-50/50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800 rounded-2xl focus:ring-4 focus:ring-primary/10 focus:border-primary dark:focus:border-primary outline-none transition-all duration-300 text-gray-900 dark:text-white font-mono shadow-sm"
          />
        </div>
        
        <div className="space-y-2 pt-2">
          <label className="text-sm font-bold text-gray-700 dark:text-gray-300 ml-1">{t.profile.securityTab.new}</label>
          <input 
            type="password" 
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            placeholder="••••••••"
            className="w-full px-5 py-4 bg-gray-50/50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800 rounded-2xl focus:ring-4 focus:ring-primary/10 focus:border-primary dark:focus:border-primary outline-none transition-all duration-300 text-gray-900 dark:text-white font-mono shadow-sm"
          />
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 font-medium flex items-center gap-1.5 before:content-[''] before:w-1.5 before:h-1.5 before:bg-primary before:rounded-full">
            {t.profile.securityTab.hint}
          </p>
        </div>
        
        <div className="pt-6">
          <button 
            disabled={isUpdating || !oldPassword || !newPassword}
            className="w-full lg:w-auto px-10 relative group overflow-hidden bg-gray-900 dark:bg-white text-white dark:text-gray-900 py-4 rounded-2xl font-bold shadow-xl hover:shadow-2xl transition-all duration-300 active:scale-95 disabled:opacity-50 disabled:pointer-events-none"
          >
            <span className="relative z-10 flex items-center justify-center gap-2">
              {isUpdating && <Loader2 className="w-5 h-5 animate-spin" />}
              {isUpdating ? t.profile.securityTab.updating : t.profile.securityTab.update}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}

function SubscriptionSettingsTab({ subscription }: { subscription: any }) {
  const isFree = !subscription || subscription.status !== 'active';
  const { t, locale } = useLanguage();
  const { token } = useAuth();
  const isAr = locale === 'ar';
  const [payments, setPayments] = useState<any[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadPayments() {
      if (!token) {
        setLoadingPayments(false);
        return;
      }
      try {
        const res = await fetch('/api/user/payments', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (active) setPayments(data.payments || []);
        }
      } catch {
        // Ignore transient fetch errors
      } finally {
        if (active) setLoadingPayments(false);
      }
    }
    loadPayments();
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="animate-in fade-in zoom-in-95 duration-500 h-full flex flex-col space-y-8">
      <div className="flex items-center gap-4">
        <div className="p-3 bg-emerald-500/10 text-emerald-500 rounded-2xl">
          <Zap className="w-8 h-8" />
        </div>
        <div>
          <h2 className="text-3xl font-black text-gray-900 dark:text-white">{t.profile.subscriptionTab.title}</h2>
          <p className="text-gray-500 dark:text-gray-400 font-medium mt-1">{t.profile.subscriptionTab.desc}</p>
        </div>
      </div>

      <div className={`relative overflow-hidden p-8 lg:p-10 rounded-[2.5rem] border ${isFree ? 'border-gray-200 dark:border-zinc-800 bg-gradient-to-b from-gray-50 to-white dark:from-zinc-900/80 dark:to-zinc-900/30' : 'border-primary/30 bg-gradient-to-br from-primary/10 via-blue-500/5 to-transparent'}`}>
        {!isFree && (
          <div className="absolute -top-24 -right-24 w-64 h-64 bg-primary/20 blur-[60px] rounded-full pointer-events-none" />
        )}

        <div className="relative z-10 flex flex-col h-full">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
            <div>
              <span className={`px-4 py-1.5 text-xs font-black tracking-wide rounded-full mb-5 inline-block ${isFree ? 'bg-gray-200 text-gray-700 dark:bg-zinc-800 dark:text-gray-300 uppercase' : 'bg-gradient-to-r from-primary to-blue-600 text-white shadow-lg shadow-primary/30 uppercase'}`}>
                {isFree ? t.profile.subscriptionTab.freePlan.badge : t.profile.subscriptionTab.proPlan.badge}
              </span>
              <h3 className="text-4xl font-black mb-3 text-gray-900 dark:text-white">
                {isFree ? t.profile.subscriptionTab.freePlan.title : t.profile.subscriptionTab.proPlan.title}
              </h3>
              <p className="text-gray-500 dark:text-gray-400 text-lg max-w-md leading-relaxed font-medium">
                {isFree ? t.profile.subscriptionTab.freePlan.desc : t.profile.subscriptionTab.proPlan.desc}
              </p>
            </div>

            <div className="shrink-0 p-5 bg-white dark:bg-zinc-950 rounded-[2rem] shadow-xl border border-gray-100 dark:border-zinc-800">
              <CreditCard className={`w-14 h-14 ${isFree ? 'text-gray-300 dark:text-gray-700' : 'text-primary drop-shadow-[0_0_15px_rgba(var(--primary),0.5)]'}`} />
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              href={`/${locale}/pricing`}
              className="w-full sm:w-auto px-8 py-3.5 bg-gradient-to-r from-gray-900 to-gray-800 dark:from-white dark:to-gray-200 text-white dark:text-gray-900 rounded-2xl font-black text-base shadow-xl hover:shadow-2xl hover:-translate-y-0.5 transition-all duration-300 active:scale-95 flex items-center justify-center gap-3 group"
            >
              <Zap className="w-5 h-5 text-yellow-400 group-hover:scale-110 transition-transform" />
              {isFree ? t.profile.subscriptionTab.upgrade : (isAr ? 'تغيير الباقة أو شحن رصيد' : 'Change Plan or Top Up')}
            </Link>

            {!isFree && subscription?.endDate && (
              <div className="bg-white/50 dark:bg-zinc-950/50 backdrop-blur-md rounded-2xl px-5 py-3 border border-gray-100 dark:border-zinc-800 inline-flex items-center gap-3">
                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">
                  {t.profile.subscriptionTab.renew}{' '}
                  <span className="font-black text-gray-900 dark:text-white bg-gray-100 dark:bg-zinc-800 px-3 py-1 rounded-lg ml-2 border border-gray-200 dark:border-zinc-700">
                    {new Date(subscription.endDate).toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}
                  </span>
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Billing & Invoices Table */}
      <div className="rounded-3xl border border-gray-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/50 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">
            {isAr ? 'سجل الفواتير والمدفوعات' : 'Payments & Invoices History'}
          </h3>
          <Link href={`/${locale}/subscription`} className="text-xs font-bold text-primary hover:underline">
            {isAr ? 'لوحة الرصيد الكاملة' : 'Full Credits Dashboard'}
          </Link>
        </div>

        {loadingPayments ? (
          <div className="flex items-center gap-2 text-sm text-gray-500 py-4">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{isAr ? 'جاري تحميل المعاملات...' : 'Loading transactions...'}</span>
          </div>
        ) : payments.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 py-4">
            {isAr ? 'لا توجد معاملات دفع مسجلة حتى الآن.' : 'No payment transactions recorded yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead>
                <tr className="border-b border-gray-200 dark:border-zinc-800 text-xs text-gray-500">
                  <th className="py-2.5 px-3">{isAr ? 'الباقة / المنتج' : 'Item'}</th>
                  <th className="py-2.5 px-3">{isAr ? 'رقم المعاملة' : 'Transaction ID'}</th>
                  <th className="py-2.5 px-3">{isAr ? 'المبلغ' : 'Amount'}</th>
                  <th className="py-2.5 px-3">{isAr ? 'الوسيلة' : 'Method'}</th>
                  <th className="py-2.5 px-3">{isAr ? 'الحالة' : 'Status'}</th>
                  <th className="py-2.5 px-3">{isAr ? 'التاريخ' : 'Date'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800/70">
                {payments.map((p) => {
                  const isPaid = p.status === 'paid' || p.status === 'successful';
                  return (
                    <tr key={p.id}>
                      <td className="py-3 px-3 font-semibold text-gray-900 dark:text-white">
                        {p.Plan?.name || p.payment_method || 'Muejam Studio'}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-gray-600 dark:text-gray-300">
                        {p.paymob_transaction_id || p.transaction_id}
                      </td>
                      <td className="py-3 px-3 font-bold">
                        {p.amount} {p.currency || 'EGP'}
                      </td>
                      <td className="py-3 px-3 text-xs text-gray-500 dark:text-gray-400">
                        {p.payment_method}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                            isPaid
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : p.status === 'pending'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : 'bg-red-500/15 text-red-600 dark:text-red-400'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-gray-500">
                        {new Date(p.created_at).toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <SupportAndRefundNotice locale={locale} />
    </div>
  );
}

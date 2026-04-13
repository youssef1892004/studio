'use client';
import { useState, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import Image from 'next/image';
import { 
  User as UserIcon, 
  Settings, 
  CreditCard, 
  LogOut, 
  Camera, 
  Upload,
  Lock,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { OtpVerificationModal } from '@/components/auth/OtpVerificationModal';
import toast from 'react-hot-toast';

export default function ProfilePage() {
  const { user, subscription, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'subscription'>('profile');
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);

  // Note: if user is null, we could render a loader or redirect. The middleware handles redirect.
  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-foreground transition-colors">
      <div className="max-w-6xl mx-auto px-4 py-12 lg:py-20 lg:px-8">
        
        {/* Page Header */}
        <div className="mb-10 text-center lg:text-right">
          <h1 className="text-3xl font-black tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-[#082D47] to-blue-600 dark:from-white dark:to-gray-400">
            إعدادات الحساب
          </h1>
          <p className="text-muted-foreground mt-2">قم بإدارة بياناتك الشخصية واشتراكاتك بسهولة.</p>
        </div>

        {/* Verification Banner */}
        {!user.emailVerified && (
          <div className="bg-gradient-to-r from-red-900/50 to-orange-900/50 border border-red-500/30 rounded-2xl mb-8 px-6 py-4 flex flex-col sm:flex-row items-center justify-between shadow-sm">
            <div className="flex items-center gap-3 mb-4 sm:mb-0">
                <AlertCircle className="w-6 h-6 text-orange-400 shrink-0" />
                <p className="text-orange-100 text-sm font-medium">حسابك غير موثق! يرجى توثيق بريدك الإلكتروني لضمان أمان حسابك.</p>
            </div>
            <button 
                onClick={() => setIsVerifyModalOpen(true)}
                className="px-6 py-2.5 bg-orange-600 hover:bg-orange-500 text-white text-sm font-bold rounded-xl transition-colors shadow-lg whitespace-nowrap"
            >
                توثيق الآن
            </button>
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-8">
          
          {/* Sidebar */}
          <div className="lg:w-1/4">
            <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-sm border border-gray-100 dark:border-zinc-800 overflow-hidden sticky top-24">
              <div className="p-6 text-center border-b border-gray-100 dark:border-zinc-800">
                <div className="w-24 h-24 mx-auto bg-primary/10 rounded-full flex items-center justify-center text-primary mb-4 relative group">
                  <UserIcon className="w-10 h-10" />
                </div>
                <h3 className="font-bold text-lg">{user.displayName || "مستخدم جديد"}</h3>
                <p className="text-sm text-muted-foreground">{user.email}</p>
              </div>
              
              <div className="p-3">
                <button 
                  onClick={() => setActiveTab('profile')}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${
                    activeTab === 'profile' 
                      ? 'bg-primary/10 text-primary font-bold' 
                      : 'text-muted-foreground hover:bg-gray-50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <Settings className="w-5 h-5" />
                  <span>البيانات الشخصية</span>
                </button>
                <button 
                  onClick={() => setActiveTab('security')}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${
                    activeTab === 'security' 
                      ? 'bg-primary/10 text-primary font-bold' 
                      : 'text-muted-foreground hover:bg-gray-50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <Lock className="w-5 h-5" />
                  <span>كلمة المرور والأمان</span>
                </button>
                <button 
                  onClick={() => setActiveTab('subscription')}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${
                    activeTab === 'subscription' 
                      ? 'bg-primary/10 text-primary font-bold' 
                      : 'text-muted-foreground hover:bg-gray-50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <CreditCard className="w-5 h-5" />
                  <span>الباقة والاشتراكات</span>
                </button>
              </div>

              <div className="p-3 border-t border-gray-100 dark:border-zinc-800">
                <button 
                  onClick={logout}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors font-medium"
                >
                  <LogOut className="w-5 h-5" />
                  <span>تسجيل الخروج</span>
                </button>
              </div>
            </div>
          </div>

          {/* Main Content Area */}
          <div className="lg:w-3/4">
            <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-sm border border-gray-100 dark:border-zinc-800 p-8 min-h-[500px]">
              
              {/* Profile Tab */}
              {activeTab === 'profile' && <ProfileSettingsTab user={user} />}

              {/* Security Tab */}
              {activeTab === 'security' && <SecuritySettingsTab />}

              {/* Subscription Tab */}
              {activeTab === 'subscription' && <SubscriptionSettingsTab subscription={subscription} />}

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
  const [phoneNumber, setPhoneNumber] = useState(''); // Would ideally pull from user if available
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
      setAvatarPreview(base64); // Optimistic update
      
      try {
        const res = await fetch('/api/profile/upload-avatar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ avatarBase64: base64 })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        toast.success('تم تحديث الصورة بنجاح!');
        user.avatarUrl = base64; // Simple direct mutation for current session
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
      toast.success("تم تحديث البيانات بنجاح!");
      user.displayName = displayName;
      user.phoneNumber = phoneNumber;
    } catch (err: any) {
      toast.error(err.message || 'حدث خطأ');
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
      <h2 className="text-2xl font-bold mb-6 text-foreground">المعلومات الشخصية</h2>
      
      <div className="flex items-center gap-6 mb-8 p-6 bg-gray-50 dark:bg-zinc-800/30 rounded-2xl border border-gray-100 dark:border-zinc-800">
        <input 
          type="file" 
          accept="image/*" 
          ref={fileInputRef} 
          onChange={handleAvatarUpload} 
          className="hidden" 
        />
        <div 
           className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center text-primary relative group overflow-hidden border-2 border-primary/20 cursor-pointer"
           onClick={() => fileInputRef.current?.click()}
        >
           {avatarPreview ? (
             <img src={avatarPreview} alt="Avatar" className="w-full h-full object-cover" />
           ) : (
             <UserIcon className="w-8 h-8" />
           )}
           <div className="absolute inset-0 bg-black/50 hidden group-hover:flex items-center justify-center">
             <Camera className="w-6 h-6 text-white" />
           </div>
        </div>
        <div>
          <h3 className="font-semibold text-lg text-foreground">الصورة الشخصية</h3>
          <p className="text-sm text-muted-foreground mt-1">يُفضل استخدام صورة مربعة (أقل من 2MB).</p>
        </div>
      </div>

      <form onSubmit={handleUpdate} className="space-y-6 max-w-xl">
        <div className="space-y-2">
          <label className="text-sm font-semibold">الاسم بالكامل</label>
          <input 
            type="text" 
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full px-4 py-3 bg-background border border-input rounded-xl focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-all"
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold">رقم الهاتف</label>
          <input 
            type="tel" 
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            className="w-full px-4 py-3 bg-background border border-input rounded-xl focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-all text-left"
            dir="ltr"
            placeholder="+123456789"
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold text-muted-foreground">البريد الإلكتروني (لا يمكن تغييره)</label>
          <input 
            type="email" 
            value={user.email}
            readOnly
            className="w-full px-4 py-3 bg-gray-50 dark:bg-[#111827] border border-input rounded-xl text-muted-foreground outline-none cursor-not-allowed opacity-70"
            dir="ltr"
          />
        </div>
        
        <button 
          disabled={isUpdating}
          className="w-full bg-[#082D47] text-white py-3 rounded-xl font-bold shadow-sm hover:shadow-md transition-all hover:bg-[#082D47B2] disabled:opacity-50"
        >
          {isUpdating ? "جاري الحفظ..." : "حفظ التغييرات"}
        </button>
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
      toast.success("تم تغيير كلمة المرور بنجاح!");
      setOldPassword('');
      setNewPassword('');
    } catch (err: any) {
      toast.error(err.message || 'فشل تغيير كلمة المرور');
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
      <h2 className="text-2xl font-bold mb-6 text-foreground">كلمة المرور والأمان</h2>
      <form onSubmit={handleChangePassword} className="space-y-6 max-w-xl">
        <div className="space-y-2">
          <label className="text-sm font-semibold">كلمة المرور الحالية</label>
          <input 
            type="password" 
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            required
            className="w-full px-4 py-3 bg-background border border-input rounded-xl focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-all text-left"
            dir="ltr"
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold">كلمة المرور الجديدة</label>
          <input 
            type="password" 
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            className="w-full px-4 py-3 bg-background border border-input rounded-xl focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-all text-left"
            dir="ltr"
          />
          <p className="text-xs text-muted-foreground mt-2">يجب أن تحتوي على 8 أحرف وأرقام ورموز.</p>
        </div>
        
        <button 
          disabled={isUpdating || !oldPassword || !newPassword}
          className="w-full bg-[#082D47] text-white py-3 rounded-xl font-bold shadow-sm hover:shadow-md transition-all hover:bg-[#082D47B2] disabled:opacity-50"
        >
          {isUpdating ? "جاري التحديث..." : "تحديث كلمة المرور"}
        </button>
      </form>
    </div>
  );
}

function SubscriptionSettingsTab({ subscription }: { subscription: any }) {
  const isFree = !subscription || subscription.status !== 'active';

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
      <h2 className="text-2xl font-bold mb-6 text-foreground">تفاصيل الباقة</h2>
      
      <div className={`p-8 rounded-3xl border ${isFree ? 'border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-800/30' : 'border-primary/20 bg-gradient-to-br from-primary/5 to-blue-500/5'}`}>
        <div className="flex items-start justify-between">
          <div>
            <span className={`px-3 py-1 text-xs font-bold rounded-full mb-4 inline-block ${isFree ? 'bg-gray-200 text-gray-700 dark:bg-zinc-700 dark:text-zinc-300' : 'bg-primary/20 text-primary'}`}>
              {isFree ? "الباقة المجانية" : "باقة البريميوم"}
            </span>
            <h3 className="text-3xl font-black mb-2 text-foreground">
              {isFree ? "باقة المتدرب (Free)" : "باقة المحترفين"}
            </h3>
            <p className="text-muted-foreground">
              {isFree ? "أنت حالياً تستخدم الخطة المجانية، قم بالترقية للوصول لكامل الميزات." : "حسابك مفعّل بكامل مزايا الاشتراك المتقدم."}
            </p>
          </div>
          
          <div className="hidden sm:block">
            <CreditCard className={`w-12 h-12 ${isFree ? 'text-gray-400' : 'text-primary'}`} />
          </div>
        </div>

        <div className="mt-8 pt-8 border-t border-black/5 dark:border-white/5">
          {isFree ? (
            <button className="bg-[#082D47] text-white px-8 py-3 rounded-xl font-bold shadow-md hover:shadow-lg transition-all hover:scale-105">
              ترقية الاشتراك الآن
            </button>
          ) : (
            <p className="text-sm font-medium">سيتم تجديد الاشتراك في: <span className="font-bold text-primary">01 ديسبمر 2026</span></p>
          )}
        </div>
      </div>
    </div>
  );
}

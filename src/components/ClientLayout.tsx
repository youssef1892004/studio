"use client";

import { Suspense } from "react";
import { AuthProvider } from "@/contexts/AuthContext";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Toaster } from "react-hot-toast";
import { PageviewTracker } from "@/components/Providers";
import { usePathname } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";
import NextTopLoader from "nextjs-toploader";

import CookieConsent from "@/components/CookieConsent";
import ScrollToTop from "@/components/ScrollToTop";

interface ClientLayoutProps {
  children: React.ReactNode;
}

export default function ClientLayout({ children }: ClientLayoutProps) {
  const pathname = usePathname();
  
  // Normalize the pathname by removing the locale prefix (e.g., /ar/projects -> /projects)
  const normalizedPath = pathname?.replace(/^\/(ar|en)/, '') || '/';

  const isStudio = normalizedPath.startsWith("/studio");
  const isToolsWorkspace = normalizedPath.startsWith("/tools");
  const isYouTubeWorkspace = normalizedPath.startsWith("/youtube");
  const isSubscriptionWorkspace = normalizedPath.startsWith("/subscription");
  const isCreationChat = /^\/projects\/[^/]+\/create(?:\/|$)/.test(normalizedPath);
  const isAuthPage = normalizedPath === "/login" || normalizedPath === "/register";
  const isHome = normalizedPath === "/projects";
  const hideMarketingChrome =
    isAuthPage ||
    isHome ||
    isStudio ||
    isToolsWorkspace ||
    isYouTubeWorkspace ||
    isSubscriptionWorkspace ||
    isCreationChat;

  return (
    <AuthProvider>
        <NextTopLoader 
            color="#EAB308" 
            height={3} 
            showSpinner={false} 
            easing="ease"
            speed={200}
        />
        <Suspense fallback={null}>
          <PageviewTracker />
        </Suspense>
        {!hideMarketingChrome && <Navbar />}
        <main
          className={
            isCreationChat
              ? "flex-1 flex flex-col w-full h-[100dvh] min-h-0 overflow-hidden"
              : "flex-1 flex flex-col w-full"
          }
        >
          {children}
        </main>
        {!hideMarketingChrome && <Footer />}

        {!isCreationChat && <CookieConsent />}
        {!isCreationChat && <ScrollToTop />}

        <Toaster
          position="top-center"
          containerStyle={{
            top: 40,
            zIndex: 9999999,
          }}
          toastOptions={{
            className: "z-[9999999]",
            style: {
              background: "rgba(15, 23, 42, 0.85)", // slate-900 with opacity
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
              color: "#F8FAFC", // slate-50
              border: "1px solid rgba(51, 65, 85, 0.5)", // slate-700
              borderRadius: "16px",
              padding: "16px 20px",
              fontSize: "15px",
              fontWeight: 600,
              boxShadow: "0 10px 40px -10px rgba(0,0,0,0.5), 0 0 20px rgba(0, 166, 251, 0.1)",
            },
            success: {
              iconTheme: {
                primary: "#10B981", // emerald-500
                secondary: "#fff",
              },
              style: {
                borderBottom: "2px solid #10B981",
              },
            },
            error: {
              iconTheme: {
                primary: "#EF4444", // red-500
                secondary: "#fff",
              },
              style: {
                borderBottom: "2px solid #EF4444",
              },
              duration: 5000,
            },
            loading: {
              iconTheme: {
                primary: "#00A6FB", // primary blue
                secondary: "#fff",
              },
              style: {
                borderBottom: "2px solid #00A6FB",
              },
            },
          }}
        />
    </AuthProvider>
  );
}

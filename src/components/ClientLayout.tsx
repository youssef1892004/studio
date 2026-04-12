"use client";

import { Suspense } from "react";
import { AuthProvider } from "@/contexts/AuthContext";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Toaster } from "react-hot-toast";
import { PHProvider, PostHogPageview } from "@/components/Providers";
import { usePathname } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";

import CookieConsent from "@/components/CookieConsent";

interface ClientLayoutProps {
  children: React.ReactNode;
}

export default function ClientLayout({ children }: ClientLayoutProps) {
  const pathname = usePathname();
  const isStudio = pathname?.startsWith("/studio");
  const isAuthPage = pathname === "/login" || pathname === "/register";
  const isHome = pathname === "/projects";

  return (
    <AuthProvider>
      <PHProvider>
        <Suspense fallback={null}>
          <PostHogPageview />
        </Suspense>
        {!isAuthPage && !isHome && !isStudio && <Navbar />}
        {children}
        {!isAuthPage && !isStudio && !isHome && <Footer />}

        <CookieConsent />

        {!isStudio && (
          <div className="fixed bottom-6 left-6 z-50">
            <ThemeToggle />
          </div>
        )}

        <Toaster
          position="bottom-center"
          containerStyle={{
            bottom: 40,
            zIndex: 9999999,
          }}
          toastOptions={{
            className: "z-[9999999]",
            style: {
              background: "#1E1E1E",
              color: "#EDEDED",
              border: "1px solid #333",
              borderRadius: "8px",
              padding: "10px 16px",
              fontSize: "14px",
              boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
            },
            success: {
              iconTheme: {
                primary: "#22c55e",
                secondary: "#fff",
              },
              style: {
                borderLeft: "4px solid #22c55e",
              },
            },
            error: {
              iconTheme: {
                primary: "#ef4444",
                secondary: "#fff",
              },
              style: {
                borderLeft: "4px solid #ef4444",
              },
              duration: 5000,
            },
            loading: {
              iconTheme: {
                primary: "#0084FF",
                secondary: "#fff",
              },
              style: {
                borderLeft: "4px solid #0084FF",
              },
            },
          }}
        />
      </PHProvider>
    </AuthProvider>
  );
}

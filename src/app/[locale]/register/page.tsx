'use client';
import AuthForm from '@/components/auth/AuthForm'
import React from 'react'
import Image from 'next/image'
import { useLanguage } from '@/contexts/LanguageContext'


export default function Register() {
  const { t, locale } = useLanguage();
  return (
    <>
      {/* main container */}
      <div className="auth-page w-full flex items-center justify-evenly font-sans">
        {/* container for image and form */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-28 items-center p-8 md:p-12 rounded-[40px] relative">

          {/* Left Side: for image */}
          <div className="flex flex-col space-y-8 z-10 m-auto md:mt-0">
            <div className="hidden md:block">
              <h1 className="text-4xl font-semibold tracking-tight">{t.auth.title}</h1>
              <p className="text-xl mt-1">{t.auth.subTitle}</p>
            </div>

            {/* Mobile Title */}
            <h2 className="text-4xl font-semibold mb-4 text-center md:hidden">
              {t.auth.createAccount}
            </h2>

            <div className="relative w-full aspect-square flex items-center justify-center flex-wrap rounded-full">
              {/*  for background blur effect */}
              <div className="absolute inset-0 rounded-full bg-gradient-to-br from-blue-500/30 to-cyan-400/30 blur-3xl dark:from-blue-900/40 dark:to-purple-900/40" />
              <Image
                src="/authPic.svg"
                alt="Signup Illustration"
                width={400}
                height={400}
                priority
                className="w-full h-auto object-contain relative z-10"
              />
            </div>
          </div>

          {/* Right Side: for form */}
          <div className="bg-transparent flex flex-col justify-center max-w-md mx-auto w-full z-10">
            {/* Desktop Title */}
            <h2 className="text-4xl font-semibold mb-8 hidden md:block">{t.auth.createAccount}</h2>
            <AuthForm mode="signup" />
          </div>
        </div>
      </div>
    </>
  )
}
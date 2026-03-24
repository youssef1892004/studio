'use client';
import AuthForm from '@/components/auth/AuthForm'
import React from 'react'
import Image from 'next/image'

export default function Register() {
  return (
    <>
      {/* main container */}
      <div dir="ltr" className="auth-page w-full min-h-screen flex items-center justify-evenly font-sans" style={{ backgroundColor: '#082D47', color: '#fff' }}>
        {/* container for image and form */}
        <div className="w-full max-w-6xl grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-28 items-center p-8 md:p-12 rounded-[40px] relative">

          {/* Left Side: for image */}
          <div className="flex flex-col space-y-8 z-10 m-auto md:mt-0">
            <div className="hidden md:block">
              <h1 className="text-4xl font-semibold tracking-tight">Studio</h1>
              <p className="text-xl mt-1">Turn ideas into motion</p>
            </div>

            {/* Mobile Title */}
            <h2 className="text-3xl font-semibold mb-4 text-center md:hidden">
              Create your account!
            </h2>

            <div className="relative w-full max-w-md aspect-square flex items-center justify-center flex-wrap rounded-full">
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
            <h2 className="text-4xl font-semibold mb-8 hidden md:block">Create your account!</h2>
            <AuthForm mode="signup" />
          </div>
        </div>
      </div>
    </>
  )
}
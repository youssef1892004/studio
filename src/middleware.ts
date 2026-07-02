import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

const locales = ['ar', 'en']
const defaultLocale = 'ar'

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  
  // Check if there is any supported locale in the pathname
  const pathnameHasLocale = locales.some(
    (locale) => pathname.startsWith(`/${locale}/`) || pathname === `/${locale}`
  )
  
  if (pathnameHasLocale) return

  // Redirect to default locale 'ar'
  request.nextUrl.pathname = `/${defaultLocale}${pathname === '/' ? '' : pathname}`
  return NextResponse.redirect(request.nextUrl)
}

export const config = {
  // Matcher ignoring `/_next/` and `/api/` and all static file extensions dynamically
  matcher: [
    '/((?!api|_next/static|_next/image|assets|logos|ffmpeg|wasm|.*\\.(?:ico|png|svg|jpg|jpeg|gif|webp|woff|woff2|ttf|eot|mp3|mp4|webm|wasm|json|ts|xml|txt|js|css|webmanifest)$).*)',
  ],
}
// middleware.ts (auth redirect and security)
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export function middleware(req: NextRequest) {
  const token = req.cookies.get('token')?.value
  // Added highly sensitive routes: '/studio', '/checkout'
  const protectedRoutes = ['/projects', '/dashboard', '/profile', '/studio', '/checkout']

  // Auth Guard: Prevent unauthorized access to sensitive application routes
  if (protectedRoutes.some(path => req.nextUrl.pathname.startsWith(path))) {
    if (!token) {
      const loginUrl = new URL('/login', req.url)
      // Pass the attempted URL so we can redirect them back after successful login
      loginUrl.searchParams.set('redirect', req.nextUrl.pathname)
      console.log('🚫 Unauthorized access attempt detected. Redirecting to:', loginUrl.pathname)
      return NextResponse.redirect(loginUrl)
    }
  }

  // Prevent authenticated users from going back to auth pages
  const authRoutes = ['/login', '/register', '/forgot-password']
  if (authRoutes.includes(req.nextUrl.pathname)) {
      if (token) {
          const dashboardUrl = new URL('/projects', req.url)
          return NextResponse.redirect(dashboardUrl)
      }
  }

  return NextResponse.next()
}

export const config = {
  // Broad matcher ensures middleware applies to all routes EXCEPT static files and APIs for maximum performance
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|\\.png|\\.jpg|\\.svg|\\.wasm|\\.js).*)',
  ],
}
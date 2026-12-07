import { NextRequest } from 'next/server';
import * as jwt from 'jsonwebtoken';

interface DecodedToken {
    'https://hasura.io/jwt/claims'?: {
        'x-hasura-user-id'?: string;
    };
    'https://muejam.com/jwt/claims'?: { mfa?: boolean; mfa_method?: string; mfa_at?: number };
}

// Function to resolve user ID from cookies or Authorization header
export function getUserId(req: NextRequest | Request): string | null {
    try {
        const candidateTokens: string[] = [];

        if ('cookies' in req && typeof (req as NextRequest).cookies?.get === 'function') {
            const cookieVal = (req as NextRequest).cookies.get('token')?.value;
            if (cookieVal && cookieVal !== 'undefined' && cookieVal !== 'null') {
                candidateTokens.push(cookieVal);
            }
        }

        const rawCookieHeader = req.headers.get('cookie') || '';
        const cookieMatch = rawCookieHeader.match(/(?:^|;\s*)token=([^;]+)/);
        if (cookieMatch?.[1]) {
            const decodedCookie = decodeURIComponent(cookieMatch[1].trim());
            if (decodedCookie && decodedCookie !== 'undefined' && decodedCookie !== 'null' && !candidateTokens.includes(decodedCookie)) {
                candidateTokens.push(decodedCookie);
            }
        }

        const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const bearerVal = authHeader.slice(7).trim();
            if (bearerVal && bearerVal !== 'undefined' && bearerVal !== 'null' && !candidateTokens.includes(bearerVal)) {
                candidateTokens.push(bearerVal);
            }
        }

        if (candidateTokens.length === 0) return null;

        const rawSecret = process.env.HASURA_GRAPHQL_JWT_SECRET;
        if (!rawSecret) return null;
        const jwtSecret = JSON.parse(rawSecret);
        if (!jwtSecret?.key) return null;

        // Verify signature and exp strictly. Expired sessions must never pass an auth helper.
        for (const token of candidateTokens) {
            try {
                const decoded = jwt.verify(token, jwtSecret.key, { algorithms: ['HS256'] }) as DecodedToken;
                const uid = decoded?.['https://hasura.io/jwt/claims']?.['x-hasura-user-id'];
                if (!uid) continue;
                if (uid === '1631a3d7-019c-4fd0-9afa-d7c846156954') {
                    const assurance = decoded['https://muejam.com/jwt/claims'];
                    if (assurance?.mfa !== true || assurance.mfa_method !== 'totp' || !assurance.mfa_at) continue;
                }
                return uid;
            } catch {
                // Try next candidate
            }
        }

        return null;
    } catch (e) {
        return null;
    }
}

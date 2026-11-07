import { NextRequest } from 'next/server';
import * as jwt from 'jsonwebtoken';

interface DecodedToken {
    'https://hasura.io/jwt/claims'?: {
        'x-hasura-user-id'?: string;
    };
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

        // 1. Try strict verification first across all candidate tokens
        for (const token of candidateTokens) {
            try {
                const decoded = jwt.verify(token, jwtSecret.key) as DecodedToken;
                const uid = decoded?.['https://hasura.io/jwt/claims']?.['x-hasura-user-id'];
                if (uid) return uid;
            } catch {
                // Try next candidate
            }
        }

        // 2. Fallback: verify signature while tolerating expired `exp` for active local/rememberMe sessions
        for (const token of candidateTokens) {
            try {
                const decoded = jwt.verify(token, jwtSecret.key, { ignoreExpiration: true }) as DecodedToken;
                const uid = decoded?.['https://hasura.io/jwt/claims']?.['x-hasura-user-id'];
                if (uid) return uid;
            } catch {
                // Invalid signature or malformed token
            }
        }

        return null;
    } catch (e) {
        return null;
    }
}

import { NextRequest } from 'next/server';
import * as jwt from 'jsonwebtoken';

interface DecodedToken {
    'https://hasura.io/jwt/claims'?: {
        'x-hasura-user-id'?: string;
    };
}

export function verifyToken(token: string): string | null {
    try {
        const rawSecret = process.env.HASURA_GRAPHQL_JWT_SECRET;
        if (!rawSecret) return null;
        const jwtSecret = JSON.parse(rawSecret);
        if (!jwtSecret?.key) return null;

        const decoded = jwt.verify(token, jwtSecret.key) as DecodedToken;
        return decoded?.['https://hasura.io/jwt/claims']?.['x-hasura-user-id'] || null;
    } catch (e) {
        return null;
    }
}

// Function to resolve user ID from cookies or Authorization header
export function getUserId(req: NextRequest | Request): string | null {
    try {
        let token: string | undefined;
        
        if ('cookies' in req && typeof (req as NextRequest).cookies.get === 'function') {
            token = (req as NextRequest).cookies.get('token')?.value;
        }

        if (!token) {
            const authHeader = req.headers.get('authorization');
            if (authHeader && authHeader.startsWith('Bearer ')) {
                token = authHeader.split(' ')[1];
            }
        }
        if (!token) return null;

        return verifyToken(token);
    } catch (e) {
        return null;
    }
}

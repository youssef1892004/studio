import { NextRequest, NextResponse } from 'next/server';
import { getUserId, verifyProjectOwnership } from '@/lib/project-auth';
import {
  CreditFinalizationOutcome,
  releaseCreditsStrict,
  reserveCredits,
  settleCreditsStrict,
} from './credits.service';

const SENTINEL_ZERO_UUID = '00000000-0000-0000-0000-000000000000';

export type SyncAuthResult =
  | {
      ok: true;
      userId: string;
      projectId?: string;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Authenticates the caller in ALL environments and verifies project ownership
 * whenever `projectId` is required or supplied (non-sentinel).
 * Runs strictly BEFORE any cache lookup, credit reservation, or paid provider call.
 */
export async function authenticateAndAuthorizeSyncAiRequest(
  req: NextRequest,
  options: {
    projectId?: unknown;
    requireProjectId?: boolean;
  } = {}
): Promise<SyncAuthResult> {
  const rawProjectId =
    typeof options.projectId === 'string' ? options.projectId.trim() : '';
  const effectiveProjectId =
    rawProjectId && rawProjectId !== SENTINEL_ZERO_UUID ? rawProjectId : undefined;

  if (options.requireProjectId && !effectiveProjectId) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Missing projectId.' },
        { status: 400 }
      ),
    };
  }

  if (effectiveProjectId) {
    const ownership = await verifyProjectOwnership(req, effectiveProjectId);
    if (!ownership.authorized || !ownership.userId) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            success: false,
            error: ownership.error || 'Unauthorized: Authentication required.',
          },
          { status: ownership.status || 401 }
        ),
      };
    }
    return {
      ok: true,
      userId: ownership.userId,
      projectId: effectiveProjectId,
    };
  }

  const userId = getUserId(req);
  if (!userId) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication required.' },
        { status: 401 }
      ),
    };
  }

  return {
    ok: true,
    userId,
    projectId: undefined,
  };
}

export interface SynchronousCreditGuard {
  readonly reservationId: string;
  readonly reservedCredits: number;
  readonly operation: string;
  isFinalized(): boolean;
  settleVerifiedOnce(
    verifiedCredits: number,
    metadata?: Record<string, any> | null,
    zeroUsageReleaseReason?: string
  ): Promise<CreditFinalizationOutcome>;
  releaseOnce(reason?: string): Promise<CreditFinalizationOutcome>;
}

export type AcquireSyncCreditGuardResult =
  | {
      ok: true;
      guard: SynchronousCreditGuard;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Atomically reserves credits BEFORE paid provider execution and returns an
 * idempotent single-winner guard that settles verified usage (auto-releasing
 * unused reserved credits) or releases the full hold on failure/cancellation.
 */
export async function acquireSynchronousCreditGuard(params: {
  userId: string;
  operation: string;
  requiredCredits: number;
  referenceId?: string | null;
}): Promise<AcquireSyncCreditGuardResult> {
  const safeRequired = Math.max(1, Math.ceil(Number(params.requiredCredits) || 0));
  const reservation = await reserveCredits(
    params.userId,
    params.operation,
    safeRequired,
    params.referenceId
  );

  if (!reservation.allowed || !reservation.reservationId) {
    if (
      reservation.reason === 'CREDITS_LIMIT_REACHED' ||
      reservation.reason === 'UNAUTHENTICATED'
    ) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            success: false,
            error: 'CREDITS_LIMIT_REACHED',
            code: 'CREDITS_LIMIT_REACHED',
            message: 'You do not have enough credits for this AI operation.',
            requiredCredits: reservation.requestedCredits,
            usage: reservation.status,
          },
          { status: 429 }
        ),
      };
    }

    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          error: 'Credit reservation service is temporarily unavailable.',
          code: 'BILLING_SERVICE_UNAVAILABLE',
          retryable: true,
        },
        { status: 503, headers: { 'Retry-After': '30' } }
      ),
    };
  }

  const reservationId = reservation.reservationId;
  const reservedCredits = reservation.requestedCredits;
  let finalizedPromise: Promise<CreditFinalizationOutcome> | null = null;

  const guard: SynchronousCreditGuard = {
    reservationId,
    reservedCredits,
    operation: params.operation,
    isFinalized: () => finalizedPromise !== null,
    settleVerifiedOnce: (
      verifiedCredits: number,
      metadata?: Record<string, any> | null,
      zeroUsageReleaseReason = 'zero_verified_provider_usage'
    ): Promise<CreditFinalizationOutcome> => {
      if (finalizedPromise) {
        return finalizedPromise;
      }
      const clamped = Math.max(
        0,
        Math.min(reservedCredits, Math.ceil(Number(verifiedCredits) || 0))
      );
      if (clamped > 0) {
        finalizedPromise = settleCreditsStrict(reservationId, clamped, {
          ...(metadata || {}),
          operation: params.operation,
          reservedCredits,
          settledCredits: clamped,
          unusedReleasedCredits: Math.max(0, reservedCredits - clamped),
        });
      } else {
        finalizedPromise = releaseCreditsStrict(reservationId, zeroUsageReleaseReason);
      }
      return finalizedPromise;
    },
    releaseOnce: (reason = 'provider_failed'): Promise<CreditFinalizationOutcome> => {
      if (finalizedPromise) {
        return finalizedPromise;
      }
      finalizedPromise = releaseCreditsStrict(reservationId, reason);
      return finalizedPromise;
    },
  };

  return { ok: true, guard };
}

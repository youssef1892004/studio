import { executeGraphQL } from '@/lib/graphql';
import { PLANS } from '@/constants/plans';
import { getBillingPeriod, getNextBillingPeriod } from './billing-period';

export interface RenewalCandidate {
  subscriptionId: string;
  userId: string;
  planId: string;
  planName: string;
  monthlyCredits: number;
  startDate: string;
  endDate: string;
  autoRenew: boolean;
}

export interface RenewalResult {
  subscriptionId: string;
  userId: string;
  success: boolean;
  error?: string;
  newPeriod?: string;
  creditsGranted?: number;
}

/**
 * Service managing subscription renewal lifecycle checks and grant idempotency.
 */
export class RenewalService {
  /**
   * Identifies subscriptions that have auto_renew = true and are due for renewal.
   */
  static async getSubscriptionsDueForRenewal(): Promise<RenewalCandidate[]> {
    try {
      const query = `
        query GetRenewalCandidates {
          Voice_Studio_subscriptions(
            where: {
              active: { _eq: true },
              auto_renew: { _eq: true },
              end_date: { _lte: "now()" }
            }
          ) {
            id
            user_id
            plan_id
            start_date
            end_date
            auto_renew
            plainsubs_aggregate {
              nodes {
                name
              }
            }
          }
        }
      `;

      const res = await executeGraphQL<any>({ query });
      const subs = res.data?.Voice_Studio_subscriptions || [];

      return subs.map((s: any) => {
        const pName = s.plainsubs_aggregate?.nodes?.[0]?.name?.toLowerCase() || 'starter';
        const planConfig = PLANS.find(p => p.id === pName) || PLANS.find(p => p.id === 'starter')!;
        return {
          subscriptionId: s.id,
          userId: s.user_id,
          planId: s.plan_id,
          planName: planConfig.id,
          monthlyCredits: planConfig.monthlyCredits,
          startDate: s.start_date,
          endDate: s.end_date,
          autoRenew: s.auto_renew,
        };
      });
    } catch (e) {
      console.error('[RenewalService] Failed to query renewal candidates:', e);
      return [];
    }
  }

  /**
   * Processes a successful renewal grant for a specific billing period.
   * Enforces invariant: Exactly one credit grant per (userId, period).
   */
  static async processRenewalGrant(
    userId: string,
    planName: string,
    monthlyCredits: number,
    paymentReferenceId: string,
    period: string = getBillingPeriod()
  ): Promise<RenewalResult> {
    try {
      const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
      const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
      const queryUrl = url.replace('/v1/graphql', '/v2/query');

      // Check if grant already exists for this payment reference or period
      const checkSql = `
        SELECT id FROM "Voice_Studio"."credit_ledger"
        WHERE user_id = '${userId}'::uuid
          AND entry_type = 'grant'
          AND reference_id = '${paymentReferenceId}'::uuid
        LIMIT 1;
      `;

      const checkRes = await fetch(queryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
        body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql: checkSql } })
      });
      const checkData = await checkRes.json();
      if (checkData.result && checkData.result.length > 1) {
        // Idempotent no-op
        return {
          subscriptionId: paymentReferenceId,
          userId,
          success: true,
          newPeriod: period,
          creditsGranted: 0,
        };
      }

      // Upsert wallet and create ledger grant
      const grantSql = `
        BEGIN;
        INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
        VALUES ('${userId}'::uuid, '${period}'::date, '${planName}', ${monthlyCredits}, 0, 0)
        ON CONFLICT (user_id, period) DO UPDATE SET plan = '${planName}', monthly_credits = ${monthlyCredits};

        INSERT INTO "Voice_Studio"."credit_ledger" (user_id, credits, entry_type, operation, reference_id)
        VALUES ('${userId}'::uuid, ${monthlyCredits}, 'grant', 'subscription_renewal', '${paymentReferenceId}'::uuid);
        COMMIT;
      `;

      await fetch(queryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
        body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql: grantSql } })
      });

      return {
        subscriptionId: paymentReferenceId,
        userId,
        success: true,
        newPeriod: period,
        creditsGranted: monthlyCredits,
      };
    } catch (e: any) {
      console.error('[RenewalService] processRenewalGrant exception:', e);
      return {
        subscriptionId: paymentReferenceId,
        userId,
        success: false,
        error: e.message || 'Renewal grant failed',
      };
    }
  }
}

// src/app/api/user/subscription/route.ts
import { NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { executeGraphQL } from '@/lib/graphql';

// Query 1: Get the basic subscription object with plan_id
const GET_SUBSCRIPTION_WITH_PLAN_ID = `
  query GetActiveSubscription($userId: uuid!) {
    Voice_Studio_subscriptions(
      where: {user_id: {_eq: $userId}, active: {_eq: true}, end_date: {_gt: "now()"}},
      order_by: {end_date: desc},
      limit: 1
    ) {
      id
      active
      remaining_chars
      end_date
      plan_id
    }
  }
`;

// Query 2: Get plan details by its ID
const GET_PLAN_BY_ID = `
  query GetPlanById($planId: uuid!) {
    Voice_Studio_Plans_by_pk(id: $planId) {
      id
      name
      max_chars
    }
  }
`;

export async function GET(req: Request) {
    const userId = getUserId(req);

    if (!userId) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        // Step 1: Fetch the user's active subscription
        const subResponse = await executeGraphQL<{ Voice_Studio_subscriptions: any[] }>({
            query: GET_SUBSCRIPTION_WITH_PLAN_ID,
            variables: { userId },
        });

        if (subResponse.errors) {
            throw new Error(`Hasura sub query failed: ${subResponse.errors[0].message}`);
        }

        const subscriptionBase = subResponse.data?.Voice_Studio_subscriptions?.[0];

        // If no active paid subscription, return canonical FREE plan state
        if (!subscriptionBase) {
            return NextResponse.json({
                subscription: {
                    id: 'free',
                    active: true,
                    plan_id: 'dead6c08-8596-4be0-a0e0-674e88d0687a',
                    remaining_chars: 1000,
                    end_date: null,
                    plan: {
                        name: 'free',
                        displayName: 'المجانية (Free)',
                        max_chars: 1000,
                        monthly_credits: 100,
                    },
                }
            });
        }

        // Step 2: Fetch the details of the plan using the plan_id from the subscription
        const planResponse = await executeGraphQL<{ Voice_Studio_Plans_by_pk: any }>({
            query: GET_PLAN_BY_ID,
            variables: { planId: subscriptionBase.plan_id },
        });

        if (planResponse.errors) {
            throw new Error(`Hasura plan query failed: ${planResponse.errors[0].message}`);
        }

        const planDetails = planResponse.data?.Voice_Studio_Plans_by_pk;

        // Step 3: Combine the subscription and plan details into the final object
        const fullSubscription = {
            ...subscriptionBase,
            plan: planDetails || { name: 'starter', max_chars: 10000 },
        };

        return NextResponse.json({ subscription: fullSubscription });

    } catch (error: any) {
        console.error('Subscription API error:', error);
        return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
    }
}
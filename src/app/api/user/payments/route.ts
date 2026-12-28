import { NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';

const GET_USER_PAYMENTS = `
  query GetUserPayments($userId: uuid!) {
    Voice_Studio_payments(
      where: { user_id: { _eq: $userId } }
      order_by: { created_at: desc }
      limit: 50
    ) {
      id
      plan_id
      amount
      currency
      payment_method
      transaction_id
      paymob_transaction_id
      status
      created_at
      Plan {
        id
        name
      }
    }
  }
`;

const GET_USER_PAYMENTS_NO_REL = `
  query GetUserPaymentsFallback($userId: uuid!) {
    Voice_Studio_payments(
      where: { user_id: { _eq: $userId } }
      order_by: { created_at: desc }
      limit: 50
    ) {
      id
      plan_id
      amount
      currency
      payment_method
      transaction_id
      paymob_transaction_id
      status
      created_at
    }
  }
`;

export async function GET(req: Request) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const graphqlUrl = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;
    const adminSecret = process.env.HASURA_ADMIN_SECRET;
    if (!graphqlUrl || !adminSecret) {
      return NextResponse.json({ error: 'Database configuration missing' }, { status: 500 });
    }

    let res = await fetch(graphqlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': adminSecret,
      },
      body: JSON.stringify({
        query: GET_USER_PAYMENTS,
        variables: { userId },
      }),
    });
    let json = await res.json();

    if (json.errors) {
      res = await fetch(graphqlUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-admin-secret': adminSecret,
        },
        body: JSON.stringify({
          query: GET_USER_PAYMENTS_NO_REL,
          variables: { userId },
        }),
      });
      json = await res.json();
    }

    if (json.errors) {
      return NextResponse.json({ error: 'Failed to load payments' }, { status: 500 });
    }

    return NextResponse.json({
      payments: json.data?.Voice_Studio_payments || [],
    });
  } catch (error) {
    console.error('[User Payments API] Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

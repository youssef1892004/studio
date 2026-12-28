import { hasuraPost } from '@/server/hasura-http';

export interface SharedLibraryWalletTransaction {
  id: string;
  type: string;
  amountEgp: number;
  method: string;
  reference: string | null;
  status: string;
  description: string | null;
  createdAt: string;
}

export interface SharedReferralEntry {
  id: string;
  referrerUserId: string;
  referredUserId: string;
  referralCode: string;
  referredRole: string;
  creditsAwarded: number;
  referredBonusCredits: number;
  status: string;
  createdAt: string;
}

export interface SharedWalletOverview {
  /** Authoritative EGP wallet balance from Muejam Library (libaray.user_wallets). NEVER silently converted to AI credits. */
  libraryWalletBalanceEgp: number;
  libraryWalletUpdatedAt: string | null;
  libraryTransactions: SharedLibraryWalletTransaction[];
  /** Shared referral program from libaray.referral_codes & libaray.referrals (rewards grant into Voice_Studio.credit_wallets). */
  referralCode: string | null;
  referralsAsReferrer: SharedReferralEntry[];
  totalReferralCreditsEarned: number;
  /** Manual payment constants matching Muejam Library reference */
  manualConfig: {
    instapayHandle: string;
    vodafoneCashNumber: string;
    supportWhatsapp: string;
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getManualPaymentConfig() {
  return {
    instapayHandle: (
      process.env.NEXT_PUBLIC_INSTAPAY_HANDLE ||
      process.env.INSTAPAY_HANDLE ||
      '01012350680'
    ).trim(),
    vodafoneCashNumber: (
      process.env.NEXT_PUBLIC_VODAFONE_CASH_NUMBER ||
      process.env.VODAFONE_CASH_NUMBER ||
      '01012350680'
    ).trim(),
    supportWhatsapp: (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || '01555222467').trim(),
  };
}

const GET_SHARED_WALLET_QUERY = `
  query GetSharedMuejamWallet($userId: uuid!) {
    libaray_user_wallets_by_pk(user_id: $userId) {
      balance_egp
      updated_at
    }
    libaray_wallet_transactions(
      where: { user_id: { _eq: $userId } }
      order_by: { created_at: desc }
      limit: 50
    ) {
      id
      type
      amount_egp
      method
      reference
      status
      description
      created_at
    }
    libaray_referral_codes_by_pk(user_id: $userId) {
      code
    }
    libaray_referrals(
      where: { referrer_user_id: { _eq: $userId } }
      order_by: { created_at: desc }
      limit: 50
    ) {
      id
      referrer_user_id
      referred_user_id
      referral_code
      referred_role
      credits_awarded
      referred_bonus_credits
      status
      created_at
    }
  }
`;

export async function getSharedWalletOverview(userId: string): Promise<SharedWalletOverview> {
  const manualConfig = getManualPaymentConfig();
  if (!UUID_RE.test(String(userId || '').trim())) {
    return {
      libraryWalletBalanceEgp: 0,
      libraryWalletUpdatedAt: null,
      libraryTransactions: [],
      referralCode: null,
      referralsAsReferrer: [],
      totalReferralCreditsEarned: 0,
      manualConfig,
    };
  }

  const graphqlUrl = (
    process.env.HASURA_GRAPHQL_URL ||
    process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
    ''
  ).trim();
  const adminSecret = (process.env.HASURA_ADMIN_SECRET || '').trim();
  if (!graphqlUrl || !adminSecret) {
    throw new Error('Hasura configuration missing');
  }

  const res = await hasuraPost(
    graphqlUrl,
    { query: GET_SHARED_WALLET_QUERY, variables: { userId } },
    { 'x-hasura-admin-secret': adminSecret },
    { requestTimeoutMs: 10_000 }
  );

  if (!res.ok) {
    throw new Error(`Shared wallet query failed (${res.status})`);
  }

  const json = JSON.parse(res.text);
  const data = json?.data || {};

  const rawTxs: any[] = Array.isArray(data.libaray_wallet_transactions)
    ? data.libaray_wallet_transactions
    : [];
  const rawRefs: any[] = Array.isArray(data.libaray_referrals) ? data.libaray_referrals : [];

  const referralsAsReferrer: SharedReferralEntry[] = rawRefs.map((r) => ({
    id: String(r.id),
    referrerUserId: String(r.referrer_user_id),
    referredUserId: String(r.referred_user_id),
    referralCode: String(r.referral_code || ''),
    referredRole: String(r.referred_role || 'reader'),
    creditsAwarded: Number(r.credits_awarded || 0),
    referredBonusCredits: Number(r.referred_bonus_credits || 0),
    status: String(r.status || 'pending'),
    createdAt: String(r.created_at || ''),
  }));

  const totalReferralCreditsEarned = referralsAsReferrer.reduce(
    (sum, r) => sum + (Number.isFinite(r.creditsAwarded) ? r.creditsAwarded : 0),
    0
  );

  return {
    libraryWalletBalanceEgp: Number(data.libaray_user_wallets_by_pk?.balance_egp || 0),
    libraryWalletUpdatedAt: data.libaray_user_wallets_by_pk?.updated_at || null,
    libraryTransactions: rawTxs.map((t) => ({
      id: String(t.id),
      type: String(t.type || 'topup'),
      amountEgp: Number(t.amount_egp || 0),
      method: String(t.method || ''),
      reference: t.reference ? String(t.reference) : null,
      status: String(t.status || 'completed'),
      description: t.description ? String(t.description) : null,
      createdAt: String(t.created_at || ''),
    })),
    referralCode: data.libaray_referral_codes_by_pk?.code || null,
    referralsAsReferrer,
    totalReferralCreditsEarned,
    manualConfig,
  };
}

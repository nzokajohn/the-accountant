/**
 * Universal subscription plans & entitlements for The Accountant.
 * Polish Statutory Guarantee (Art. 70 Ordynacja podatkowa):
 *   historicalExportsAlwaysAllowed is ALWAYS true on every plan — downgraded or free users
 *   can ALWAYS view and export their historical invoices, JPK_V7M, ZUS DRA, and KSeF UPOs.
 */

export const PLANS = {
  beta_free: {
    id: 'beta_free',
    audience: 'all',
    pricePlnMonthly: 0,
    features: {
      historicalExportsAlwaysAllowed: true,
      ksefLiveSync: true,
      aiOcrMonthlyLimit: 500,
      cyclicAutoSend: true,
      pueZusSoapSync: true,
      maxManagedClients: 50,
      maxConnectedClients: 50
    }
  },
  jdg_starter: {
    id: 'jdg_starter',
    audience: 'jdg',
    pricePlnMonthly: 0,
    features: {
      historicalExportsAlwaysAllowed: true,
      ksefLiveSync: true,
      aiOcrMonthlyLimit: 10,
      cyclicAutoSend: false,
      pueZusSoapSync: false,
      maxManagedClients: 0,
      maxConnectedClients: 0
    }
  },
  jdg_pro: {
    id: 'jdg_pro',
    audience: 'jdg',
    pricePlnMonthly: 49,
    stripePriceEnv: 'STRIPE_PRICE_JDG_PRO_MONTHLY',
    features: {
      historicalExportsAlwaysAllowed: true,
      ksefLiveSync: true,
      aiOcrMonthlyLimit: 300,
      cyclicAutoSend: true,
      pueZusSoapSync: true,
      maxManagedClients: 0,
      maxConnectedClients: 0
    }
  },
  accountant_practice_s: {
    id: 'accountant_practice_s',
    audience: 'accountant',
    pricePlnMonthly: 149,
    stripePriceEnv: 'STRIPE_PRICE_ACCOUNTANT_S_MONTHLY',
    features: {
      historicalExportsAlwaysAllowed: true,
      ksefLiveSync: true,
      aiOcrMonthlyLimit: 1000,
      cyclicAutoSend: true,
      pueZusSoapSync: true,
      maxManagedClients: 15,
      maxConnectedClients: 30
    }
  },
  accountant_practice_m: {
    id: 'accountant_practice_m',
    audience: 'accountant',
    pricePlnMonthly: 349,
    stripePriceEnv: 'STRIPE_PRICE_ACCOUNTANT_M_MONTHLY',
    features: {
      historicalExportsAlwaysAllowed: true,
      ksefLiveSync: true,
      aiOcrMonthlyLimit: 3000,
      cyclicAutoSend: true,
      pueZusSoapSync: true,
      maxManagedClients: 50,
      maxConnectedClients: 100
    }
  },
  accountant_practice_l: {
    id: 'accountant_practice_l',
    audience: 'accountant',
    pricePlnMonthly: 699,
    stripePriceEnv: 'STRIPE_PRICE_ACCOUNTANT_L_MONTHLY',
    features: {
      historicalExportsAlwaysAllowed: true,
      ksefLiveSync: true,
      aiOcrMonthlyLimit: 10000,
      cyclicAutoSend: true,
      pueZusSoapSync: true,
      maxManagedClients: 250,
      maxConnectedClients: 500
    }
  }
};

export function isCommercialBillingActive(env = process.env) {
  const mode = String(env.OPERATOR_MODE || 'private_beta').trim().toLowerCase();
  const hasKey = Boolean(String(env.STRIPE_SECRET_KEY || '').trim());
  const hasNip = /^\d{10}$/.test(String(env.OPERATOR_NIP || '').replace(/\D/g, ''));
  return mode === 'registered_business' && hasKey && hasNip;
}

export function resolveEffectivePlan(userRecord = {}, env = process.env) {
  if (!isCommercialBillingActive(env)) {
    return {
      planId: 'beta_free',
      status: 'beta',
      billingLive: false,
      plan: PLANS.beta_free
    };
  }

  const sub = userRecord?.subscription || {};
  const activeStatuses = new Set(['active', 'trialing']);
  if (sub.planId && PLANS[sub.planId] && activeStatuses.has(String(sub.status || '').toLowerCase())) {
    return {
      planId: sub.planId,
      status: sub.status,
      currentPeriodEnd: sub.currentPeriodEnd || null,
      cancelAtPeriodEnd: Boolean(sub.cancelAtPeriodEnd),
      billingLive: true,
      plan: PLANS[sub.planId]
    };
  }

  // Grandfathered beta accounts or default free starter
  const fallbackId = sub.grandfatheredBeta ? 'beta_free' : 'jdg_starter';
  return {
    planId: fallbackId,
    status: sub.status || 'free',
    currentPeriodEnd: sub.currentPeriodEnd || null,
    cancelAtPeriodEnd: Boolean(sub.cancelAtPeriodEnd),
    billingLive: true,
    plan: PLANS[fallbackId]
  };
}

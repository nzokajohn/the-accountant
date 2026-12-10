import { resolveEffectivePlan } from '../utils/plans.js';

/**
 * Middleware enforcing proactive plan entitlements once commercial billing is live.
 * Always passes in private_beta mode and never blocks Polish statutory 5-year archiving/exports.
 */
export function requireFeature(featureKey, { loadUsers } = {}) {
  return (req, res, next) => {
    try {
      const users = typeof loadUsers === 'function' ? loadUsers() : {};
      const userRec = users?.[req.authUser] || {};
      const effective = resolveEffectivePlan(userRec);
      const allowed = effective.plan?.features?.[featureKey];
      if (allowed === false || allowed === 0) {
        return res.status(402).json({
          error: 'This feature requires an upgraded plan.',
          code: 'PLAN_UPGRADE_REQUIRED',
          feature: featureKey,
          currentPlan: effective.planId
        });
      }
      req.entitlements = effective;
      return next();
    } catch {
      return res.status(500).json({ error: 'Failed to evaluate account entitlements.' });
    }
  };
}

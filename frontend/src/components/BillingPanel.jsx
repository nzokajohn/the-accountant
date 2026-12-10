import React, { useEffect, useState } from 'react';
import { CreditCard, CheckCircle2, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../utils/apiClient';

export default function BillingPanel({ isPl = false }) {
  const [status, setStatus] = useState(null);
  const [busyPlan, setBusyPlan] = useState('');

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/billing/status', { suppressAuthHook: true })
      .then((data) => { if (!cancelled) setStatus(data); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const handleCheckout = async (planId) => {
    setBusyPlan(planId);
    try {
      const data = await apiFetch('/api/billing/checkout-session', {
        method: 'POST',
        body: { planId }
      });
      if (data?.url) {
        window.location.href = data.url;
      }
    } catch (err) {
      toast.error(err?.message || (isPl ? 'Nie udało się uruchomić płatności.' : 'Could not start checkout.'));
    } finally {
      setBusyPlan('');
    }
  };

  const handlePortal = async () => {
    setBusyPlan('portal');
    try {
      const data = await apiFetch('/api/billing/portal-session', { method: 'POST', body: {} });
      if (data?.url) window.location.href = data.url;
    } catch (err) {
      toast.error(err?.message || (isPl ? 'Nie udało się otworzyć portalu subskrypcji.' : 'Could not open billing portal.'));
    } finally {
      setBusyPlan('');
    }
  };

  const planLabels = {
    beta_free: isPl ? 'Open Beta (Bezpłatny)' : 'Open Beta (Free)',
    jdg_starter: 'JDG Starter',
    jdg_pro: 'JDG Pro',
    accountant_practice_s: isPl ? 'Biuro S (do 15 firm)' : 'Practice S (up to 15)',
    accountant_practice_m: isPl ? 'Biuro M (do 50 firm)' : 'Practice M (up to 50)',
    accountant_practice_l: isPl ? 'Biuro L (do 250 firm)' : 'Practice L (up to 250)'
  };

  const currentPlanId = status?.planId || 'beta_free';
  const billingLive = Boolean(status?.billingLive);
  const audience = status?.role === 'accountant' ? 'accountant' : 'jdg';
  const paidPlans = (status?.availablePlans || []).filter(p => p.audience === audience && p.pricePlnMonthly > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <CreditCard size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'hsl(var(--text-primary))' }}>
            {isPl ? 'Aktualny plan:' : 'Current Plan:'}
          </span>
          <span className="badge-unified badge-unified-success">
            <CheckCircle2 size={12} /> {planLabels[currentPlanId] || currentPlanId}
          </span>
        </div>

        {billingLive && status?.hasStripeCustomer && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busyPlan === 'portal'}
            onClick={handlePortal}
            style={{ minHeight: '36px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <ExternalLink size={13} />
            <span>{isPl ? 'Zarządzaj subskrypcją / Anuluj (Stripe)' : 'Manage / Cancel Subscription (Stripe)'}</span>
          </button>
        )}
      </div>

      <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
        {!billingLive
          ? (isPl
              ? 'The Accountant działa obecnie w bezpłatnej fazie Open Beta — wszystkie funkcje (KSeF 2.0, JPK_V7M, ZUS DRA, L4 e-ZLA, Panel Biura) są w pełni odblokowane bez podawania karty. Niezależnie od planu, dostęp i eksport archiwalnych dokumentów (5 lat wg Art. 70 Ordynacji podatkowej) pozostają zawsze bezpłatne.'
              : 'The Accountant is currently in Free Open Beta — all features (KSeF 2.0, JPK_V7M, ZUS DRA, L4 e-ZLA, Accountant Portal) are unlocked with no credit card required. Regardless of plan changes, historical exports (5-year statutory retention per Polish Tax Ordinance Art. 70) always remain accessible.')
          : (isPl
              ? 'Płatności obsługuje Stripe (BLIK, Przelewy24, karta, NIP do faktury VAT). Anulowanie w dowolnym momencie 1 kliknięciem w portalu Stripe — dostęp do archiwalnych faktur i JPK nigdy nie jest blokowany.'
              : 'Payments are processed via Stripe (BLIK, Przelewy24, card, VAT NIP collection). Cancel anytime in 1 click via Stripe Customer Portal — historical invoice & JPK exports are never locked.')}
      </div>

      {billingLive && paidPlans.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.75rem' }}>
          {paidPlans.map((plan) => {
            const isCurrent = currentPlanId === plan.id;
            return (
              <div
                key={plan.id}
                style={{
                  padding: '0.85rem',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${isCurrent ? 'hsl(var(--accent-primary))' : 'hsl(var(--border-color))'}`,
                  backgroundColor: 'hsl(var(--bg-panel))',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem'
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'hsl(var(--text-primary))' }}>
                  {planLabels[plan.id] || plan.id}
                </div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: 'hsl(var(--accent-primary))' }}>
                  {plan.pricePlnMonthly} PLN <span style={{ fontSize: '0.74rem', fontWeight: 500, color: 'hsl(var(--text-muted))' }}>/ {isPl ? 'mies.' : 'mo'}</span>
                </div>
                <button
                  type="button"
                  className={isCurrent ? 'btn btn-secondary' : 'btn btn-primary'}
                  disabled={isCurrent || Boolean(busyPlan)}
                  onClick={() => handleCheckout(plan.id)}
                  style={{ minHeight: '36px', fontSize: '0.78rem', marginTop: 'auto' }}
                >
                  {isCurrent
                    ? (isPl ? 'Aktywny plan' : 'Current Plan')
                    : (busyPlan === plan.id ? (isPl ? 'Przekierowuję…' : 'Redirecting…') : (isPl ? 'Wybierz plan' : 'Upgrade Plan'))}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Accountant bell: turns the client roster (GET /api/accountant/clients) into notification items
// in the same shape NotificationBell renders for JDG users.
import { getWarsawDateParts } from './taxBaseline.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function isClientFrozen(clientOrSettings, monthStr = '') {
  if (!clientOrSettings) return false;
  const st = String(clientOrSettings.ceidgStatus || '').toLowerCase();
  if (st.includes('zawiesz') || st.includes('suspend') || st.includes('frozen')) return true;
  const periods = Array.isArray(clientOrSettings.suspensionPeriods) ? clientOrSettings.suspensionPeriods : [];
  if (periods.length === 0) return false;
  const checkDate = monthStr ? `${monthStr}-15` : getWarsawDateParts(new Date()).ymd;
  return periods.some((p) => {
    const start = String(p?.start || '').slice(0, 10);
    const end = String(p?.end || '').slice(0, 10);
    if (!start) return false;
    return checkDate >= start && (!end || checkDate <= end);
  });
}

export function previousMonth(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const monthLabel = (monthStr) => `${monthStr.slice(5, 7)}.${monthStr.slice(0, 4)}`;
const clientKey = (c) => (c.type === 'linked' ? `l:${c.clientUsername}` : `m:${c.clientId}`);

/**
 * @param {object} p
 * @param {object} p.current  roster for the current month
 * @param {object} p.previous roster for the previous month (closing status)
 * @param {string} p.today    YYYY-MM-DD (Warsaw)
 * @param {number} p.nowMs
 * @param {boolean} p.isEn
 */
export function buildAccountantNotifications({ current = {}, previous = {}, today, nowMs = Date.now(), isEn = false }) {
  const items = [];
  const push = (item) => items.push({ category: 'clients', severity: 'medium', isUrgent: false, createdAtMs: nowMs, ...item });
  const linked = Array.isArray(current.linked) ? current.linked : [];
  const managed = Array.isArray(current.managed) ? current.managed : [];
  const all = [...linked, ...managed];
  const nameOfUser = (username) => linked.find((c) => c.clientUsername === username)?.companyName || username;
  const thisMonth = today.slice(0, 7);
  const lastMonth = previousMonth(thisMonth);
  const day = Number(today.slice(8, 10));

  // 1. CEIDG auto-matched requests waiting for accept/decline
  for (const r of current.incomingRequests || []) {
    push({
      id: `acc_req_${r.id}`, severity: 'high', isUrgent: true, tab: 'dashboard',
      createdAtMs: Date.parse(r.createdAt) || nowMs,
      title: isEn ? `New client request: ${r.clientCompanyName || r.clientUsername}` : `Nowe zgłoszenie klienta: ${r.clientCompanyName || r.clientUsername}`,
      detail: isEn ? 'The client named your office as proxy in CEIDG. Accept or decline on the dashboard.' : 'Klient wskazał Twoje biuro jako pełnomocnika w CEIDG. Zaakceptuj lub odrzuć na pulpicie.',
      counterparty: r.clientNip ? `NIP ${r.clientNip}` : ''
    });
  }

  // 2. Invitation outcomes
  for (const inv of current.invites || []) {
    const who = inv.clientLabel || (inv.acceptedBy && nameOfUser(inv.acceptedBy)) || inv.targetEmail || (inv.targetNip ? `NIP ${inv.targetNip}` : '');
    const acceptedMs = Date.parse(inv.acceptedAt || '');
    const declinedMs = Date.parse(inv.declinedAt || '');
    const expiresMs = Date.parse(inv.expiresAt || '');
    if (inv.status === 'accepted' && nowMs - acceptedMs < 14 * DAY_MS) {
      push({
        id: `acc_inv_ok_${inv.token || inv.acceptedAt}`, tab: 'clients', createdAtMs: acceptedMs,
        title: isEn ? `${who || 'Client'} accepted your invitation` : `${who || 'Klient'} przyjął zaproszenie`,
        detail: isEn ? 'The client is now linked — their documents appear in Clients.' : 'Klient jest połączony — jego dokumenty widzisz w zakładce Klienci.'
      });
    } else if (inv.status === 'declined' && nowMs - declinedMs < 14 * DAY_MS) {
      push({
        id: `acc_inv_no_${inv.token || inv.declinedAt}`, tab: 'dashboard', createdAtMs: declinedMs,
        title: isEn ? `${who || 'Client'} declined your invitation` : `${who || 'Klient'} odrzucił zaproszenie`,
        detail: isEn ? 'You can contact the client or add them as an off-app client.' : 'Możesz skontaktować się z klientem albo dodać go jako klienta poza aplikacją.'
      });
    } else if (inv.status === 'expired' && nowMs - expiresMs < 7 * DAY_MS) {
      push({
        id: `acc_inv_exp_${inv.token || inv.expiresAt}`, tab: 'dashboard', createdAtMs: expiresMs,
        title: isEn ? `Invitation expired: ${who || 'client'}` : `Zaproszenie wygasło: ${who || 'klient'}`,
        detail: isEn ? 'The client did not accept within 7 days. Send a new invitation.' : 'Klient nie przyjął zaproszenia w ciągu 7 dni. Wyślij nowe.'
      });
    } else if (inv.status === 'pending' && expiresMs - nowMs > 0 && expiresMs - nowMs < 2 * DAY_MS) {
      push({
        id: `acc_inv_soon_${inv.token || inv.expiresAt}`, severity: 'low', tab: 'dashboard',
        title: isEn ? `Invitation expires soon: ${who || 'client'}` : `Zaproszenie wkrótce wygaśnie: ${who || 'klient'}`,
        detail: isEn ? 'Remind the client to accept it.' : 'Przypomnij klientowi, aby je przyjął.'
      });
    }
  }

  // 3. Clients ending cooperation
  for (const c of linked.filter((x) => x.terminationRequested)) {
    push({
      id: `acc_term_${c.clientUsername}_${c.terminationRequestedAt}`, severity: 'high', isUrgent: true, tab: 'clients',
      createdAtMs: Date.parse(c.terminationRequestedAt) || nowMs,
      title: isEn ? `${c.companyName} wants to end cooperation` : `${c.companyName} chce zakończyć współpracę`,
      detail: c.terminationMessage || (isEn ? 'Review and accept the termination in the client profile.' : 'Sprawdź i zaakceptuj wypowiedzenie w profilu klienta.')
    });
  }
  for (const d of current.recentDisconnects || []) {
    push({
      id: `acc_disc_${d.clientUsername}_${d.terminatedAt}`, tab: 'clients', createdAtMs: Date.parse(d.terminatedAt) || nowMs,
      title: isEn ? `Client disconnected: ${d.clientUsername}` : `Klient odłączył się od biura: ${d.clientUsername}`,
      detail: isEn ? 'You no longer have access to this client’s documents.' : 'Nie masz już dostępu do dokumentów tego klienta.'
    });
  }

  // 4. Months sent for review
  for (const [roster, month] of [[previous, lastMonth], [current, thisMonth]]) {
    for (const c of [...(roster.linked || []), ...(roster.managed || [])].filter((x) => x.closingStatus === 'ready_for_review')) {
      push({
        id: `acc_review_${clientKey(c)}_${month}`, severity: 'high', isUrgent: true, tab: 'clients',
        title: isEn ? `${c.companyName}: ${monthLabel(month)} ready for review` : `${c.companyName}: ${monthLabel(month)} do weryfikacji`,
        detail: isEn ? 'The client marked the month as complete. Review costs and publish the settlement.' : 'Klient zakończył miesiąc. Zweryfikuj koszty i opublikuj rozliczenie.'
      });
    }
  }

  // 5. Closing deadline: previous month not yet published (ZUS/PIT on the 20th, JPK_V7 on the 25th)
  if (day >= 10 && day <= 25) {
    const prevAll = [...(previous.linked || []), ...(previous.managed || [])];
    const open = prevAll.filter((c) => c.closingStatus !== 'published' && !isClientFrozen(c, lastMonth));
    if (open.length > 0) {
      push({
        id: `acc_deadline_${lastMonth}_${open.length}`, severity: day >= 16 ? 'high' : 'medium', isUrgent: day >= 16, tab: 'clients',
        title: isEn
          ? `${open.length} client${open.length > 1 ? 's' : ''} without a published settlement for ${monthLabel(lastMonth)}`
          : `Rozliczenie za ${monthLabel(lastMonth)} nieopublikowane: ${open.length} klient${open.length > 1 ? 'ów' : ''}`,
        detail: isEn ? 'ZUS and PIT advances are due on the 20th, JPK_V7 on the 25th.' : 'ZUS i zaliczka PIT do 20., JPK_V7 do 25. dnia miesiąca.',
        counterparty: open.slice(0, 3).map((c) => c.companyName).join(', ') + (open.length > 3 ? '…' : '')
      });
    }
  }

  // 6. Suspended (frozen) businesses this month
  for (const c of all.filter((x) => isClientFrozen(x, thisMonth))) {
    push({
      id: `acc_frozen_${clientKey(c)}_${thisMonth}`, severity: 'low', tab: 'clients',
      title: isEn ? `${c.companyName}: business suspended` : `${c.companyName}: działalność zawieszona`,
      detail: isEn ? 'CEIDG shows a suspension this month — no ZUS contributions are due for that period.' : 'CEIDG pokazuje zawieszenie w tym miesiącu — za ten okres nie płaci się składek ZUS.'
    });
  }

  return items;
}

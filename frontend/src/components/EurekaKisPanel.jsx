import React, { useState } from 'react';
import { Search, BookOpen, ExternalLink, Sparkles, Copy, X, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL } from '../utils/config';

const QUICK_TOPICS = [
  { labelPl: 'IP Box 5%', labelEn: 'IP Box 5%', query: 'IP Box programista 5%' },
  { labelPl: 'Samochód 75% KUP', labelEn: 'Car 75% KUP', query: 'samochód osobowy koszty uzyskania przychodu 75%' },
  { labelPl: 'Ryczałt IT 12%', labelEn: 'Ryczałt IT 12%', query: 'ryczałt 12% usługi programistyczne PKWiU' },
  { labelPl: 'Biuro w domu', labelEn: 'Home Office', query: 'część mieszkania działalność gospodarcza koszty' },
  { labelPl: 'KSeF odliczenie VAT', labelEn: 'KSeF VAT', query: 'KSeF odliczenie podatku VAT termin' }
];

export default function EurekaKisPanel({ lang = 'pl', settings = {} }) {
  const isEn = lang === 'en';
  const [query, setQuery] = useState('');
  const [signature, setSignature] = useState('');
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(null);
  const [aiAnswer, setAiAnswer] = useState(null);
  const [selectedDoc, setSelectedDoc] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const runSearch = async (overrideQuery = null) => {
    const q = (overrideQuery !== null ? overrideQuery : query).trim();
    const sig = signature.trim();
    if (!q && !sig) {
      toast.error(isEn ? 'Enter a keyword or KIS signature' : 'Wpisz frazę lub sygnaturę KIS');
      return;
    }
    if (overrideQuery !== null) setQuery(overrideQuery);
    setLoading(true);
    setAiAnswer(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/eureka/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ query: q, signature: sig, page: 0, pageSize: 10 })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'EUREKA search failed');
      setResults(Array.isArray(data.items) ? data.items : []);
      setTotal(data.total ?? 0);
    } catch (err) {
      toast.error(err.message || (isEn ? 'Failed to query EUREKA MF' : 'Błąd zapytania do EUREKA MF'));
    } finally {
      setLoading(false);
    }
  };

  const runAiSummary = async () => {
    const q = query.trim();
    if (!q) {
      toast.error(isEn ? 'Enter a tax question first' : 'Wpisz pytanie podatkowe');
      return;
    }
    setAiLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/eureka/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          question: q,
          lang,
          taxScheme: settings?.taxScheme || 'ryczalt'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'EUREKA AI failed');
      setAiAnswer(data.answer || null);
      if (data.aiError && !data.answer) {
        toast.info(isEn ? 'Showing KIS citations (AI summary unavailable)' : 'Wyświetlono interpretacje KIS (podsumowanie AI niedostępne)');
      }
      if (Array.isArray(data.items) && data.items.length > 0) {
        setResults(data.items);
        setTotal(data.total ?? data.items.length);
      }
    } catch (err) {
      toast.error(err.message || (isEn ? 'AI synthesis unavailable' : 'Podsumowanie AI niedostępne'));
    } finally {
      setAiLoading(false);
    }
  };

  const openDetail = async (id) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/eureka/interpretation/${encodeURIComponent(id)}`, {
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load interpretation');
      setSelectedDoc(data);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '1rem', color: 'hsl(var(--text-primary))' }}>
              <BookOpen size={17} style={{ color: 'hsl(var(--accent-primary))' }} />
              {isEn ? 'KIS Tax Interpretations (MF EUREKA)' : 'Interpretacje Podatkowe KIS (EUREKA MF)'}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem' }}>
              {isEn
                ? 'Search 550,000+ official Ministry of Finance / KIS tax rulings by keyword or signature.'
                : 'Przeszukuj 550 000+ oficjalnych interpretacji indywidualnych i ogólnych KIS z bazy eureka.mf.gov.pl.'}
            </div>
          </div>
          <a
            href="https://eureka.mf.gov.pl/"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary"
            style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', textDecoration: 'none' }}
          >
            eureka.mf.gov.pl <ExternalLink size={12} />
          </a>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 2fr) minmax(160px, 1fr) auto auto', gap: '0.5rem', alignItems: 'center' }}>
          <input
            type="text"
            className="form-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runSearch()}
            placeholder={isEn ? 'Search topic (e.g. IP Box, ryczałt 12%, leasing)...' : 'Szukaj tematu (np. IP Box, ryczałt 12%, leasing)...'}
            style={{ fontSize: '0.84rem' }}
          />
          <input
            type="text"
            className="form-input"
            value={signature}
            onChange={(e) => setSignature(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runSearch()}
            placeholder={isEn ? 'Signature (e.g. 0112-KDIL3)' : 'Sygnatura (np. 0112-KDIL3)'}
            style={{ fontSize: '0.84rem' }}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => runSearch()}
            disabled={loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', padding: '0.48rem 0.85rem' }}
          >
            {loading ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
            {isEn ? 'Search KIS' : 'Szukaj'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={runAiSummary}
            disabled={aiLoading || loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', padding: '0.48rem 0.85rem', borderColor: 'hsla(var(--accent-primary) / 0.4)', color: 'hsl(var(--accent-primary))' }}
            title={isEn ? 'Summarize top KIS rulings with AI + citations' : 'Podsumuj interpretacje KIS przez AI z cytatami'}
          >
            {aiLoading ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
            {isEn ? 'AI + Citations' : 'AI + Cytaty'}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          {QUICK_TOPICS.map((topic) => (
            <button
              key={topic.query}
              type="button"
              onClick={() => runSearch(topic.query)}
              style={{
                fontSize: '0.73rem',
                padding: '0.22rem 0.6rem',
                borderRadius: '999px',
                border: '1px solid hsl(var(--border-color))',
                backgroundColor: 'hsla(var(--bg-panel) / 0.5)',
                color: 'hsl(var(--text-secondary))',
                cursor: 'pointer'
              }}
            >
              {isEn ? topic.labelEn : topic.labelPl}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.73rem', color: 'hsl(var(--text-muted))', backgroundColor: 'hsla(var(--accent-warning) / 0.08)', padding: '0.45rem 0.7rem', borderRadius: '6px' }}>
          <AlertTriangle size={13} style={{ color: 'hsl(var(--accent-warning))', flexShrink: 0 }} />
          <span>
            {isEn
              ? 'Individual KIS interpretations reflect authority practice (Art. 14a-14s Ordynacja Podatkowa) and legally protect only the applicant.'
              : 'Interpretacje indywidualne KIS nie są źródłem prawa (Art. 14a-14s Ordynacji podatkowej) i chronią wyłącznie wnioskodawcę.'}
          </span>
        </div>
      </div>

      {aiAnswer && (
        <div className="glass-panel" style={{ padding: '1.1rem 1.25rem', borderLeft: '3px solid hsl(var(--accent-primary))' }}>
          <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'hsl(var(--accent-primary))' }}>
            <Sparkles size={14} /> {isEn ? 'AI Synthesis Grounded in EUREKA KIS Rulings' : 'Podsumowanie AI na podstawie interpretacji EUREKA KIS'}
          </div>
          <div style={{ fontSize: '0.84rem', lineHeight: 1.55, color: 'hsl(var(--text-primary))', whiteSpace: 'pre-wrap' }}>
            {aiAnswer.summary}
          </div>
          {Array.isArray(aiAnswer.keyTakeaways) && aiAnswer.keyTakeaways.length > 0 && (
            <ul style={{ margin: '0.5rem 0 0 1.1rem', padding: 0, fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
              {aiAnswer.keyTakeaways.map((pt, i) => <li key={i}>{pt}</li>)}
            </ul>
          )}
        </div>
      )}

      {total !== null && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-muted))' }}>
            {isEn ? `Found ${total} matching documents` : `Znaleziono ${total} pasujących dokumentów`}
          </div>
          {results.length === 0 ? (
            <div className="glass-panel" style={{ padding: '1.25rem', textAlign: 'center', fontSize: '0.84rem', color: 'hsl(var(--text-muted))' }}>
              {isEn ? 'No EUREKA rulings matched your query.' : 'Brak interpretacji pasujących do zapytania.'}
            </div>
          ) : results.map((item) => (
            <div key={item.id || item.signature} className="glass-panel" style={{ padding: '0.9rem 1.1rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.82rem', color: 'hsl(var(--accent-primary))', fontFamily: 'monospace' }}>
                    {item.signature || `#${item.id}`}
                  </span>
                  {item.issueDate && (
                    <span style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))' }}>{item.issueDate}</span>
                  )}
                  {item.status && (
                    <span style={{ fontSize: '0.7rem', padding: '0.12rem 0.45rem', borderRadius: '4px', backgroundColor: 'hsla(var(--bg-panel) / 0.7)', color: 'hsl(var(--text-secondary))' }}>
                      {item.status}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  {item.signature && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                      onClick={() => {
                        navigator.clipboard?.writeText(item.signature);
                        toast.success(isEn ? 'Signature copied' : 'Skopiowano sygnaturę');
                      }}
                    >
                      <Copy size={11} /> {isEn ? 'Copy' : 'Kopiuj'}
                    </button>
                  )}
                  {item.id && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
                      onClick={() => openDetail(item.id)}
                      disabled={detailLoading}
                    >
                      {isEn ? 'Read Text' : 'Treść'}
                    </button>
                  )}
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontSize: '0.72rem', color: 'hsl(var(--accent-primary))', display: 'inline-flex', alignItems: 'center', gap: '0.2rem', textDecoration: 'none' }}
                  >
                    EUREKA <ExternalLink size={11} />
                  </a>
                </div>
              </div>
              <div style={{ fontSize: '0.83rem', color: 'hsl(var(--text-primary))', lineHeight: 1.45 }}>
                {item.thesis || (isEn ? 'No thesis summary available.' : 'Brak opisu tezy.')}
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedDoc && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 99999, backgroundColor: 'rgba(9, 11, 17, 0.82)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={() => setSelectedDoc(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '720px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', padding: '1.5rem', borderRadius: '16px', backgroundColor: 'hsl(var(--bg-surface))', color: 'hsl(var(--text-primary))', border: '1px solid hsla(var(--text-primary) / 0.12)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65)', gap: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', fontFamily: 'monospace', color: 'hsl(var(--accent-primary))' }}>
                  {selectedDoc.signature}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>
                  {selectedDoc.author} &bull; {selectedDoc.issueDate}
                </div>
              </div>
              <button type="button" className="modal-close-btn" aria-label={isEn ? 'Close' : 'Zamknij'} onClick={() => setSelectedDoc(null)}>
                <X size={16} />
              </button>
            </div>
            {selectedDoc.thesis && (
              <div style={{ fontSize: '0.83rem', fontWeight: 600, color: 'hsl(var(--text-primary))', backgroundColor: 'hsla(var(--bg-panel) / 0.5)', padding: '0.65rem 0.8rem', borderRadius: '6px' }}>
                {selectedDoc.thesis}
              </div>
            )}
            <div style={{ overflowY: 'auto', fontSize: '0.82rem', lineHeight: 1.55, color: 'hsl(var(--text-secondary))', whiteSpace: 'pre-wrap', paddingRight: '0.35rem' }}>
              {selectedDoc.excerpt}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

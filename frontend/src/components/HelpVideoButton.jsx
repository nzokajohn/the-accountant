import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, X, PlayCircle } from 'lucide-react';
import { useEscapeKey } from '../utils/useEscapeKey';
import { formatChapterTime, findChapterForTab } from '../utils/helpVideo';

// Videos + chapter manifests are static files served by nginx from /help-videos/ (outside the app bundle),
// so a re-recorded video only needs new files on the server, not an app deploy.
const HELP_BASE = '/help-videos';


function HelpVideoModal({ role, lang, currentTab, onClose }) {
  const isPl = lang === 'pl';
  const videoRef = useRef(null);
  const [manifest, setManifest] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | missing
  const [currentTime, setCurrentTime] = useState(0);
  useEscapeKey(true, onClose);

  useEffect(() => {
    let cancelled = false;
    fetch(`${HELP_BASE}/${role}-${isPl ? 'pl' : 'en'}.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => { if (!cancelled) { setManifest(data); setStatus('ready'); } })
      .catch(() => { if (!cancelled) setStatus('missing'); });
    return () => { cancelled = true; };
  }, [role, isPl]);

  const chapters = Array.isArray(manifest?.chapters) ? manifest.chapters : [];
  const hereChapter = findChapterForTab(chapters, currentTab);
  const activeIdx = chapters.reduce((acc, ch, i) => (currentTime + 0.25 >= Number(ch.start) ? i : acc), 0);

  const seekTo = (sec) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Number(sec) || 0;
    v.play().catch(() => {});
  };

  return createPortal(
    <div className="modal-overlay" onClick={onClose} style={{ padding: '1rem' }}>
      <div
        className="modal-card glass-panel help-video-card"
        role="dialog"
        aria-modal="true"
        aria-label={isPl ? 'Film instruktażowy' : 'How-to video'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="help-video-head">
          <div>
            <div className="help-video-kicker">
              <PlayCircle size={13} aria-hidden="true" />
              <span>{isPl ? 'Pomoc' : 'Help'}</span>
            </div>
            <h3 className="help-video-title">
              {manifest?.title || (isPl ? 'Jak działa aplikacja' : 'How the app works')}
            </h3>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label={isPl ? 'Zamknij' : 'Close'}>
            <X size={18} />
          </button>
        </div>

        {status === 'missing' && (
          <p className="help-video-empty">
            {isPl ? 'Film instruktażowy będzie dostępny wkrótce.' : 'The how-to video will be available soon.'}
          </p>
        )}

        {status !== 'missing' && (
          <div className="help-video-body">
            <div className="help-video-player">
              {manifest && (
                <video
                  ref={videoRef}
                  src={manifest.video}
                  poster={manifest.poster || undefined}
                  controls
                  autoPlay
                  playsInline
                  preload="metadata"
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                >
                  {manifest.captions && (
                    <track kind="captions" src={manifest.captions} srcLang={isPl ? 'pl' : 'en'} label={isPl ? 'Polski' : 'English'} default />
                  )}
                </video>
              )}
            </div>

            {chapters.length > 0 && (
              <nav className="help-video-chapters" aria-label={isPl ? 'Rozdziały' : 'Chapters'}>
                <div className="help-video-chapters-label">{isPl ? 'Rozdziały' : 'Chapters'}</div>
                <ol>
                  {chapters.map((ch, i) => (
                    <li key={`${ch.start}-${ch.title}`}>
                      <button
                        type="button"
                        className={`help-video-chapter${i === activeIdx ? ' is-active' : ''}`}
                        onClick={() => seekTo(ch.start)}
                        aria-current={i === activeIdx ? 'true' : undefined}
                      >
                        <span className="help-video-chapter-time">{formatChapterTime(ch.start)}</span>
                        <span className="help-video-chapter-name">{ch.title}</span>
                        {hereChapter === ch && (
                          <span className="badge-unified badge-unified-info help-video-here">
                            {isPl ? 'Tu jesteś' : 'You are here'}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export default function HelpVideoButton({ role = 'jdg', lang = 'en', currentTab }) {
  const [open, setOpen] = useState(false);
  const isPl = lang === 'pl';
  const label = isPl ? 'Film: jak działa aplikacja' : 'Video: how the app works';
  return (
    <>
      <button
        type="button"
        className="pro-icon-btn"
        onClick={() => setOpen(true)}
        data-tooltip={label}
        data-tooltip-pos="bottom"
        aria-label={label}
      >
        <Info size={16} />
      </button>
      {open && typeof document !== 'undefined' && (
        <HelpVideoModal role={role === 'accountant' ? 'accountant' : 'jdg'} lang={lang} currentTab={currentTab} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

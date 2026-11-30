import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Shows a Word (DOCX) material on the page, so learners can read it without
// downloading. The file is drawn in the browser (docx-preview, loaded only when
// a document is opened); nothing is sent to an outside viewer.
export default function DocxViewer({ resource, onClose }) {
  const bodyRef = useRef(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [{ renderAsync }, response] = await Promise.all([import('docx-preview'), fetch(resource.fileUrl)]);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        if (cancelled || !bodyRef.current) return;
        bodyRef.current.innerHTML = '';
        await renderAsync(blob, bodyRef.current, undefined, {
          className: 'docx',
          inWrapper: true,
          // Phones: let the text fit the screen instead of a page-wide sheet.
          ignoreWidth: window.innerWidth < 900,
          breakPages: true,
          experimental: true,
        });
        if (!cancelled) setStatus('ready');
      } catch {
        if (!cancelled) setStatus('error');
      }
    })();
    return () => { cancelled = true; };
  }, [resource.fileUrl]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center bg-slate-900/60 p-0 sm:p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={resource.title}
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-5xl flex-col overflow-hidden bg-white shadow-2xl sm:rounded-2xl"
      >
        <header className="flex items-center gap-3 border-b border-stone-200 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold text-slate-900">{resource.title}</h2>
            <p className="text-xs text-slate-500">Word document</p>
          </div>
          <a href={resource.fileUrl} className="hidden rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-stone-50 sm:inline-block">Download</a>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-stone-100">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="relative min-h-0 flex-1 overflow-auto bg-stone-100">
          {status === 'loading' && <p className="p-6 text-center text-sm text-slate-500">Opening the document…</p>}
          {status === 'error' && (
            <div className="p-6 text-center text-sm text-slate-600">
              <p>This document couldn’t be shown here.</p>
              <a href={resource.fileUrl} className="mt-3 inline-block rounded-lg border border-brand-600 px-3.5 py-2 font-medium text-brand-700 hover:bg-brand-50">Download it instead</a>
            </div>
          )}
          <div ref={bodyRef} className={status === 'ready' ? '' : 'hidden'} />
        </div>
      </section>
    </div>,
    document.body,
  );
}

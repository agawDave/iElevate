import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';

// The last address of each page (its tab, search and page number), so going
// back returns to where the person left off. Kept while the app is open.
const lastVisits = new Map();

export const lastVisit = (path) => lastVisits.get(path) || path;

// Called by AppLayout on every page.
export function useRememberPage() {
  const { pathname, search } = useLocation();
  useEffect(() => { lastVisits.set(pathname, pathname + search); }, [pathname, search]);
}

// "← Back to …", to the page as the person left it.
export default function BackLink({ to, className = '', children }) {
  return (
    <Link to={lastVisit(to)} className={`text-sm text-slate-500 hover:text-brand-600 ${className}`}>← {children}</Link>
  );
}

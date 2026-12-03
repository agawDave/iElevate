import Sidebar from './Sidebar';
import AppFooter from './AppFooter';
import { useRememberPage } from '../ui/BackLink';

// The sidebar, and the page centred in the space beside it (so wide screens
// don't leave a big empty area on the right), with the footer at the bottom
// (at the bottom of the window when the page is short).
export default function AppLayout({ children }) {
  useRememberPage();
  return (
    <div className="min-h-screen bg-stone-50 text-slate-900 flex flex-col lg:flex-row print:block print:bg-white">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col px-4 pt-5 sm:px-6 lg:px-8 lg:pt-8 print:block print:p-0">
        <div className="page-enter mx-auto w-full max-w-6xl flex-1 print:max-w-none">{children}</div>
        <AppFooter />
      </main>
    </div>
  );
}

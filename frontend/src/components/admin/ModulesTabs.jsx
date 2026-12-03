import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import { HeaderTabs } from './Directory';

// The admin Modules page's tabs, like the Activity log's (?tab=approval): the
// phases' status (?tab=status, counts the ongoing ones), the phases, their
// modules (?tab=modules), and approving the modules specialists make for them.
export default function ModulesTabs() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [counts, setCounts] = useState({});
  useEffect(() => {
    const load = () => axiosClient.get('/admin/nav-counts').then((response) => setCounts(response.data.data)).catch(() => {});
    load();
    // Both tabs announce changes (a module added, a review), so the counts update at once.
    window.addEventListener('admin-counts-changed', load);
    return () => window.removeEventListener('admin-counts-changed', load);
  }, []);

  function choose(value) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('tab', value); else next.delete('tab');
    setSearchParams(next);
  }

  return (
    <HeaderTabs
      compact={false}
      label="Modules"
      value={searchParams.get('tab') || ''}
      onChange={choose}
      tabs={[
        { value: 'status', label: 'Project status', count: counts.ongoing_phases },
        { value: '', label: 'Phases', count: counts.phases },
        { value: 'modules', label: 'Modules', count: counts.design_modules },
        { value: 'approval', label: 'Waiting Approval', count: counts.pending_modules, alert: counts.pending_modules > 0 },
      ]}
    />
  );
}

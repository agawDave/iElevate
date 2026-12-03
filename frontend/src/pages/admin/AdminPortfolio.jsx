import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import BackLink from '../../components/ui/BackLink';
import AppLayout from '../../components/layout/AppLayout';
import axiosClient from '../../api/axiosClient';
import PortfolioView from '../../components/portfolio/PortfolioView';
import { AdminHeader } from '../../components/admin/Directory';
import { headerPrimaryClass } from '../../components/layout/PageHeader';
import { SkeletonLines } from '../../components/ui/Skeleton';

// An admin views (and can print) a beneficiary's portfolio, read-only.
export default function AdminPortfolio() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(null);
    axiosClient.get(`/admin/beneficiaries/${id}/portfolio`)
      .then((response) => setData(response.data.data))
      .catch((requestError) => setError(requestError.response?.data?.message || 'Unable to load this portfolio.'));
  }, [id]);

  return (
    <AppLayout>
      <div>
        <BackLink to="/admin/beneficiaries" className="mb-2 inline-block print:hidden">Back to Beneficiaries</BackLink>
        <AdminHeader
          title={data ? `Portfolio: ${data.person.name}` : 'Portfolio'}
          actions={<button type="button" onClick={() => window.print()} disabled={!data} className={headerPrimaryClass}>Print / Save as PDF</button>}
        />
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {!data && !error && <SkeletonLines lines={10} label="Loading this portfolio…" className="rounded-2xl border border-stone-200 bg-white p-6" />}
        {data && <PortfolioView data={data} own={false} />}
      </div>
    </AppLayout>
  );
}

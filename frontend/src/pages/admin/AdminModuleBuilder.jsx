import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import axiosClient, { setActingSpecialist } from '../../api/axiosClient';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/layout/PageHeader';
import { PersonCell } from '../../components/admin/Directory';
import LineIcon from '../../components/ui/LineIcon';
import { SkeletonLines } from '../../components/ui/Skeleton';
import { adminModuleBuilderPath, contentSummary, moduleStatusOf } from '../../lib/moduleStatus';
import { ModuleEditor } from '../SpecialistModuleEditor';
import BackLink from '../../components/ui/BackLink';

// Admin → Modules → a module's content. Module content belongs to a specialist
// (beneficiaries learn from the specialist they're matched to), so the admin
// first picks one of the specialists who teach the topic, then builds their
// module with the same editor specialists use, and publishes it.
export default function AdminModuleBuilder() {
  const { topicId } = useParams();
  const [searchParams] = useSearchParams();
  const specialistId = Number(searchParams.get('specialist')) || null;
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  // The specialist the requests currently go out as; the editor waits for it.
  const [actingAs, setActingAs] = useState(null);

  useEffect(() => {
    setList(null);
    setError('');
    axiosClient.get(`/admin/training-design/modules/${topicId}/specialists`)
      .then((response) => setList(response.data.data))
      .catch((requestError) => setError(requestError.response?.data?.message || 'Unable to load this module.'));
  }, [topicId, specialistId]);

  useEffect(() => {
    setActingSpecialist(specialistId);
    setActingAs(specialistId);
    return () => setActingSpecialist(null);
  }, [specialistId]);

  if (specialistId) {
    if (actingAs !== specialistId) return <AppLayout><SkeletonLines lines={8} label="Loading the module…" /></AppLayout>;
    const others = (list?.specialists || []).filter((specialist) => specialist.id !== specialistId);
    return (
      <ModuleEditor
        key={specialistId}
        topicId={topicId}
        admin={{
          backTo: '/admin/modules',
          header: others.length > 0 && (
            <p className="mb-5 text-sm text-slate-500">
              Building for another specialist? <Link to={adminModuleBuilderPath(topicId)} className="font-semibold text-brand-600 hover:underline">Choose a different specialist</Link>
            </p>
          ),
        }}
      />
    );
  }

  return (
    <AppLayout>
      <BackLink to="/admin/modules">Back to Modules</BackLink>
      <div className="mt-3">
        <PageHeader
          eyebrow={list ? `${list.topic.phase} · Module content` : 'Module content'}
          title={list ? `Build a module: ${list.topic.title}` : 'Build a module'}
          subtitle="Each specialist teaching this module has their own version, with their own materials and pre/post-test. Choose whose version to build or edit. You can publish it straight away."
        />
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {!list && !error && <SkeletonLines lines={6} label="Loading specialists…" className="rounded-2xl border border-stone-200 bg-white p-6" />}
      {list && !list.specialists.length && (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-slate-600">
          <p className="font-semibold text-slate-900">No specialist teaches {list.topic.title} yet.</p>
          <p className="mt-1">A module&apos;s content belongs to the specialist who teaches it. Once a specialist adds this module to their teaching plan, you can build their module here.</p>
        </div>
      )}
      {list?.specialists.length > 0 && (
        <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white">
          {list.specialists.map((specialist) => {
            const status = moduleStatusOf(specialist.module);
            return (
              <li key={specialist.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <PersonCell
                    name={specialist.name}
                    avatar={specialist.avatar}
                    detail={specialist.module ? `${specialist.module.title} · ${contentSummary(specialist.counts)}` : 'Hasn’t started a module for this yet'}
                  />
                </div>
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-bold ${status.style}`}>
                  {status.check && <LineIcon name="check" strokeWidth={2.5} className="h-3 w-3" />}{status.label}
                </span>
                <Link
                  to={adminModuleBuilderPath(topicId, specialist.id)}
                  className="rounded-lg border border-brand-600 bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                >
                  {specialist.module ? 'Edit module' : 'Build module'}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </AppLayout>
  );
}

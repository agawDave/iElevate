import { announcementDate } from '../lib/announcements';

// One announcement from the admin: title, when, and the message as written.
export default function AnnouncementCard({ announcement, isNew = false, actions = null }) {
  return (
    <article className={`rounded-2xl border bg-white p-5 ${isNew ? 'border-accent-500 ring-1 ring-accent-100' : 'border-stone-200'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-[17px] font-semibold text-slate-900">
            {announcement.title}
            {isNew && <span className="rounded-full bg-accent-500 px-2 py-0.5 text-[11px] font-bold text-brand-900">New</span>}
          </h2>
          <p className="text-xs text-slate-500">
            {announcement.authorName} · {announcementDate(announcement.createdAt)}{announcement.edited ? ' · edited' : ''}
          </p>
        </div>
        {actions}
      </div>
      <p className="mt-3 whitespace-pre-line break-words text-sm leading-6 text-slate-700">{announcement.body}</p>
    </article>
  );
}

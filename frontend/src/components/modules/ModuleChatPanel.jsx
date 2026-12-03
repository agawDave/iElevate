import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import useConversation from '../chat/useConversation';
import { formatTime } from '../../lib/sessions';
import { avatarTint, initials } from '../../lib/people';

const STATUS_LABELS = { ongoing: 'Ongoing', completed: 'Completed' };
const STATUS_STYLES = {
  ongoing: 'bg-brand-50 text-brand-600',
  completed: 'bg-emerald-50 text-emerald-700',
};
const BAND_LABELS = { beginner: 'Beginner', developing: 'Developing', proficient: 'Proficient', strong: 'Strong' };

export function Avatar({ name, src, size = 'h-8 w-8' }) {
  return src ? (
    <img src={src} alt="" className={`${size} shrink-0 rounded-full object-cover`} />
  ) : (
    <span className={`${size} flex shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${avatarTint(name)}`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

// The private chat for one topic between a learner and their specialist,
// shown in a side panel from the Modules page. Chat only: the actions
// (profile, materials, sessions, marking completed, certificates) are on the
// learner's row and the topic's card.
export default function ModuleChatPanel({ conversation, module, isSpecialist, onChanged, onClose }) {
  const { user } = useAuth();
  const { messages, error, canSend, send, listRef } = useConversation(conversation.id, onChanged);
  const [draft, setDraft] = useState('');

  const otherName = conversation.otherUserName || (isSpecialist ? 'your learner' : 'your specialist');
  const firstName = otherName.split(' ')[0];
  const reasons = (module.matchReasons || []).filter((reason) => reason !== `Teaches ${module.title}`);

  function sendMessage(event) {
    event.preventDefault();
    if (send(draft.trim())) setDraft('');
  }

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={`Chat with ${otherName}`}>
      <header className="flex items-center gap-3 border-b border-slate-200 px-5 py-3.5">
        <Avatar name={otherName} src={conversation.otherUserAvatar} size="h-10 w-10" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate font-bold text-slate-900">
            {otherName}
            {conversation.status && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${STATUS_STYLES[conversation.status]}`}>
                {STATUS_LABELS[conversation.status]}
              </span>
            )}
          </p>
          <p className="truncate text-xs text-slate-500">{module.title} · {isSpecialist ? 'your learner' : 'your specialist'}</p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close chat" className="shrink-0 rounded-lg px-2 text-xl leading-none text-slate-500 hover:bg-stone-100">×</button>
        )}
      </header>

      {isSpecialist && (conversation.learnerNotes || conversation.learnerBand) && (
        <details className="border-b border-slate-200 bg-brand-50/50 px-5 py-2 text-sm">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-brand-600">About {firstName}</summary>
          <div className="mt-2 space-y-1.5 pb-1">
            {conversation.learnerBand && (
              <p className="text-slate-700"><span className="font-semibold">Pre-assessment level for this topic:</span> {BAND_LABELS[conversation.learnerBand] || conversation.learnerBand}</p>
            )}
            {conversation.learnerNotes && (
              <p className="whitespace-pre-line text-slate-700"><span className="font-semibold">They told us:</span> {conversation.learnerNotes}</p>
            )}
          </div>
        </details>
      )}
      {!isSpecialist && reasons.length > 0 && (
        <details className="border-b border-slate-200 bg-emerald-50/60 px-5 py-2 text-sm">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-emerald-700">Why {firstName} is your specialist</summary>
          <ul className="mt-2 list-disc space-y-0.5 pb-1 pl-5 text-slate-700">
            {reasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        </details>
      )}

      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/70 px-5 py-4">
        {!messages.length && (
          <p className="py-10 text-center text-sm text-slate-400">No messages yet. Say hello to {firstName}!</p>
        )}
        {messages.map((message) => {
          const senderId = message.sender_id ?? message.senderId;
          const isMine = String(senderId) === String(user?.id);
          // Learners on the left, specialists on the right, for both viewers.
          const fromLearner = isSpecialist ? !isMine : isMine;
          const senderName = isMine ? user?.fullName || 'You' : otherName;
          return (
            <div key={message.id} className={`flex w-full items-end gap-2 ${fromLearner ? 'justify-start' : 'justify-end'}`}>
              {fromLearner && <Avatar name={senderName} src={isMine ? user?.avatarUrl : conversation.otherUserAvatar} />}
              <div className={`flex min-w-0 max-w-[75%] flex-col ${fromLearner ? 'items-start' : 'items-end'}`}>
                <span className="mb-1 px-1 text-[12px] text-slate-500">
                  <span className="font-medium">{senderName}</span> · {formatTime(message.created_at ?? message.createdAt)}
                </span>
                <div className={`whitespace-pre-line break-words rounded-2xl px-4 py-2.5 text-sm shadow-sm ${fromLearner ? 'rounded-bl-md border border-slate-100 bg-white text-slate-800' : 'rounded-br-md bg-brand-600 text-white'}`}>
                  {message.body}
                </div>
              </div>
              {!fromLearner && <Avatar name={senderName} src={isMine ? user?.avatarUrl : conversation.otherUserAvatar} />}
            </div>
          );
        })}
      </div>

      <form onSubmit={sendMessage} className="flex items-center gap-2 border-t border-slate-200 p-3">
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={5000}
          disabled={!canSend}
          aria-label={`Message ${otherName}`}
          placeholder={canSend ? `Message ${firstName}…` : 'Connecting to chat…'}
          className="h-10 min-w-0 flex-1 rounded-full bg-slate-100 px-4 text-sm outline-none focus:ring-2 focus:ring-brand-300 disabled:cursor-not-allowed disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!draft.trim() || !canSend}
          className="rounded-lg bg-accent-500 px-5 py-2.5 text-sm font-semibold text-brand-900 hover:bg-accent-550 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Send
        </button>
      </form>
      {error && <p role="alert" className="px-4 pb-3 text-sm text-red-600">{error}</p>}
    </section>
  );
}

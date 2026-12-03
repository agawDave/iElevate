import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import { useAuth } from '../../context/AuthContext';

// Log in and Sign up (/login and /signup): a small frosted-glass card that slides
// in from the right over the dimmed landing page. Switching between them stays
// in the card; clicking outside or Escape goes back to the landing page.

// A labelled field: white text label, white box (an optional button sits inside on the right).
function Field({ id, label, hint, trailing, ...inputProps }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-white">
        {label}{hint && <span className="font-normal text-white/70"> {hint}</span>}
      </label>
      <div className="relative mt-1">
        <input id={id} {...inputProps} className={`block w-full rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent-500 ${trailing ? 'pr-16' : ''}`} />
        {trailing}
      </div>
    </div>
  );
}

// iELEVATE's main-action orange, with navy text (white on this orange is too faint to read).
const buttonClass = 'w-full rounded-lg bg-accent-500 px-4 py-2.5 text-sm font-bold text-brand-900 shadow transition hover:bg-accent-550 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50';
const errorClass = 'rounded-lg border border-red-300/50 bg-red-600/40 px-3 py-2 text-sm text-white';
const linkClass = 'font-semibold text-white underline underline-offset-2 hover:text-accent-500';

function LoginForm() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [error, setError] = useState('');
  const [accountNotice, setAccountNotice] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setAccountNotice(null);
    setSubmitting(true);
    try {
      await login(form.email, form.password);
      navigate('/dashboard');
    } catch (err) {
      const response = err.response?.data;
      if (response?.accountStatus === 'suspended') {
        setAccountNotice(response);
      } else {
        setError(response?.message || 'Login failed');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field
          id="login-email"
          label="Email address"
          type="text"
          autoComplete="username"
          placeholder="you@example.com"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          required
          autoFocus
        />
        <Field
          id="login-password"
          label="Password"
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          required
          trailing={(
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 rounded-r-lg px-3 text-xs font-semibold text-brand-600 hover:bg-brand-50"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          )}
        />

        <div className="-mt-2 text-right">
          <button type="button" onClick={() => setForgotOpen((open) => !open)} aria-expanded={forgotOpen} className="text-xs font-semibold text-white/90 underline underline-offset-2 hover:text-accent-500">Forgot password?</button>
        </div>
        {/* No email reset: the project leader gives them a temporary password (Manage users → Reset password). */}
        {forgotOpen && (
          <p role="status" className="rounded-lg border border-white/30 bg-white/10 px-3 py-2 text-sm text-white">
            Ask the ELEVATE project leader to reset it. They’ll give you a temporary password. After you log in, change it in <span className="font-semibold">Profile</span>.
          </p>
        )}

        {error && <p role="alert" className={errorClass}>{error}</p>}

        <div className="pt-1">
          <button type="submit" disabled={submitting} className={buttonClass}>
            {submitting ? 'Logging in…' : 'Log in'}
          </button>
        </div>
      </form>

      {accountNotice && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 px-4 text-slate-900" role="alertdialog" aria-modal="true" aria-labelledby="account-notice-title">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-red-600">Account access</p>
                <h2 id="account-notice-title" className="text-xl font-semibold mt-1">Account {accountNotice.accountStatus}</h2>
              </div>
              <button type="button" onClick={() => setAccountNotice(null)} aria-label="Close" className="text-slate-400 hover:text-slate-700 text-xl leading-none">×</button>
            </div>
            <p className="text-sm text-slate-600 mt-4">Your account cannot sign in because it has been {accountNotice.accountStatus}. Contact the administrator to ask about the decision and next steps.</p>
            {accountNotice.adminContact ? (
              <div className="mt-4 rounded-lg bg-stone-50 p-4">
                <p className="text-sm font-medium">Administrator: {accountNotice.adminContact.full_name}</p>
                <a href={`mailto:${accountNotice.adminContact.email}`} className="text-sm text-brand-600 hover:underline">{accountNotice.adminContact.email}</a>
              </div>
            ) : (
              <p className="text-sm text-slate-500 mt-4">No administrator contact is currently available.</p>
            )}
            <button type="button" onClick={() => setAccountNotice(null)} className="mt-5 w-full rounded-lg bg-accent-500 hover:bg-accent-550 py-2.5 text-sm font-semibold text-brand-900">Close</button>
          </div>
        </div>
      )}
    </>
  );
}

// Beneficiaries sign up here on their own. Specialists sign up only with an
// invite link from the project leader (/signup?invite=…), which fills in their
// email and makes them a specialist.
function SignupForm() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite') || '';
  const [invite, setInvite] = useState(inviteToken ? { loading: true } : null);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    schoolOrOrg: '',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!inviteToken) return;
    axiosClient.get(`/auth/invite/${encodeURIComponent(inviteToken)}`)
      .then((response) => {
        const data = response.data.data;
        setInvite(data);
        setForm((previous) => ({ ...previous, email: data.email, fullName: previous.fullName || data.fullName }));
      })
      .catch((requestError) => setInvite({ error: requestError.response?.data?.message || 'This invite link doesn’t work.' }));
  }, [inviteToken]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await register(invite?.email
        ? { ...form, userType: 'specialist', inviteToken }
        : { ...form, userType: 'beneficiary' });
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-xl border border-white/30 bg-white/10 px-3 py-2.5 text-white">
        {invite?.loading && <p className="text-sm">Checking your invite…</p>}
        {invite?.error && <p role="alert" className="text-sm">{invite.error} You can still sign up below as a beneficiary.</p>}
        {invite?.email && (
          <>
            <p className="text-sm font-semibold">You’re invited to join as a specialist{invite.roleLabel ? ` (${invite.roleLabel})` : ''}</p>
            <p className="mt-0.5 text-xs text-white/80">Teach topics · Create modules</p>
          </>
        )}
        {!invite && (
          <>
            <p className="text-sm font-semibold">Join as a beneficiary</p>
            <p className="mt-0.5 text-xs text-white/80">Pre-assessment · Learn with a specialist. Specialists join with an invite link from the project leader.</p>
          </>
        )}
      </div>

      <Field
        id="signup-name"
        label="Full name"
        type="text"
        autoComplete="name"
        value={form.fullName}
        onChange={(e) => setForm({ ...form, fullName: e.target.value })}
        required
        autoFocus
      />
      <Field
        id="signup-school"
        label="School or organization"
        hint="(optional)"
        type="text"
        autoComplete="organization"
        value={form.schoolOrOrg}
        onChange={(e) => setForm({ ...form, schoolOrOrg: e.target.value })}
      />
      <Field
        id="signup-email"
        label="Email address"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        value={form.email}
        onChange={(e) => setForm({ ...form, email: e.target.value })}
        readOnly={Boolean(invite?.email)}
        required
      />
      <Field
        id="signup-password"
        label="Password"
        hint="(at least 8 characters)"
        type="password"
        autoComplete="new-password"
        value={form.password}
        onChange={(e) => setForm({ ...form, password: e.target.value })}
        required
        minLength={8}
      />

      {error && <p role="alert" className={errorClass}>{error}</p>}

      <div className="pt-1">
        <button type="submit" disabled={submitting} className={buttonClass}>
          {submitting ? 'Creating account…' : 'Create my account'}
        </button>
      </div>
    </form>
  );
}

const COPY = {
  login: { title: 'Welcome back', subtitle: 'Log in to your iELEVATE account.', ask: 'Don’t have an account?', switchTo: '/signup', switchLabel: 'Sign up' },
  signup: { title: 'Create your account', subtitle: 'Join iELEVATE and start your skill journey.', ask: 'Already have an account?', switchTo: '/login', switchLabel: 'Log in' },
};

// mode: 'login' or 'signup'. Closing goes back to the landing page (/).
export default function AuthPanel({ mode }) {
  const navigate = useNavigate();
  const copy = COPY[mode];
  const close = () => navigate('/');

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') navigate('/'); };
    window.addEventListener('keydown', onKey);
    // The landing page behind doesn't scroll (or show its scroll bar) while the panel is open.
    document.documentElement.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = '';
    };
  }, [navigate]);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto [scrollbar-width:none]" role="dialog" aria-modal="true" aria-labelledby="auth-panel-title">
      <button type="button" tabIndex={-1} aria-label="Close" onClick={close} className="fixed inset-0 cursor-default bg-slate-900/40" />
      {/* Still scrolls on short screens; clicks beside the card reach the close layer. */}
      <div className="pointer-events-none relative flex min-h-full items-center justify-end px-4 py-8 sm:pr-10">
        <section className="drawer-enter pointer-events-auto w-full max-w-sm rounded-xl border border-white/25 bg-white/15 px-6 py-6 text-white shadow-2xl backdrop-blur-md sm:px-7">
          {/* Keyed by mode, so switching between Log in and Sign up slides the new one in. */}
          <div key={mode} className="slide-enter">
            <div className="flex items-start justify-between gap-3">
              <h2 id="auth-panel-title" className="text-2xl font-extrabold tracking-tight">{copy.title}</h2>
              <button type="button" onClick={close} aria-label="Close" className="-mr-2 rounded-lg px-2 text-2xl leading-none text-white/80 hover:bg-white/10 hover:text-white">×</button>
            </div>
            <p className="mt-1 text-sm text-white/85">{copy.subtitle}</p>
            <div className="mt-5">{mode === 'login' ? <LoginForm /> : <SignupForm />}</div>
            <p className="mt-5 text-center text-sm text-white/85">
              {copy.ask}{' '}
              <button type="button" onClick={() => navigate(copy.switchTo, { replace: true })} className={linkClass}>{copy.switchLabel}</button>
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

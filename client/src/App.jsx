import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { readToken, saveToken, removeToken, SESSION_KEY } from './session.js';
import Feed from './Feed.jsx';
import Notifications from './Notifications.jsx';

export default function App() {
  const [interactionRevision, setInteractionRevision] = useState(0);
  const interaction = useCallback(
    () => setInteractionRevision((value) => value + 1),
    [],
  );
  const [token, setToken] = useState(readToken),
    [user, setUser] = useState(null),
    [checking, setChecking] = useState(Boolean(token)),
    [sessionError, setSessionError] = useState(''),
    [retry, setRetry] = useState(0);
  const [mode, setMode] = useState('login'),
    [busy, setBusy] = useState(false),
    [formError, setFormError] = useState('');
  const formRequest = useRef(null),
    mounted = useRef(false),
    authBusy = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      formRequest.current?.abort();
    };
  }, []);
  function signOut(message = '') {
    formRequest.current?.abort();
    removeToken();
    setToken('');
    setUser(null);
    setChecking(false);
    setSessionError(message);
    setFormError('');
  }
  useEffect(() => {
    if (!token) {
      setChecking(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setChecking(true);
    setSessionError('');
    api('/auth/me', { token, signal: controller.signal })
      .then((data) => {
        if (active) setUser(data.user);
      })
      .catch((error) => {
        if (!active || error.name === 'AbortError') return;
        if (error.status === 401) {
          removeToken();
          setToken('');
          setUser(null);
          setSessionError('Your session expired. Please sign in again.');
        } else setSessionError(error.message);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [token, retry]);
  useEffect(() => {
    const storage = (event) => {
      if (event.key === SESSION_KEY || event.key === null) {
        const next = readToken();
        if (next !== token) {
          setUser(null);
          setToken(next);
          setSessionError('');
        }
      }
    };
    window.addEventListener('storage', storage);
    return () => window.removeEventListener('storage', storage);
  }, [token]);
  async function authenticate(event) {
    event.preventDefault();
    if (authBusy.current) return;
    const form = event.currentTarget,
      fields = new FormData(form);
    const password = String(fields.get('password'));
    if (new TextEncoder().encode(password).length > 72) {
      setFormError('Password must be at most 72 UTF-8 bytes.');
      return;
    }
    authBusy.current = true;
    setBusy(true);
    setFormError('');
    setSessionError('');
    const controller = new AbortController();
    formRequest.current = controller;
    try {
      const body = {
        email: String(fields.get('email')).trim(),
        password,
        ...(mode === 'register'
          ? { name: String(fields.get('name')).trim() }
          : {}),
      };
      const data = await api(
        `/auth/${mode === 'register' ? 'register' : 'login'}`,
        { method: 'POST', signal: controller.signal, body },
      );
      if (!mounted.current || controller.signal.aborted) return;
      if (typeof data.token !== 'string' || !data.user?.id)
        throw new Error('Unexpected sign-in response. Please try again.');
      saveToken(data.token);
      form.reset();
      setUser(null);
      setToken(data.token);
    } catch (error) {
      if (mounted.current && error.name !== 'AbortError')
        setFormError(error.message);
    } finally {
      authBusy.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <>
      <header className="site-header">
        <a className="brand" href="/" aria-label="DocNow community home">
          <span className="brand-symbol" aria-hidden="true">
            d<span>+</span>
          </span>
          <span>
            Doc<span className="brand-now">Now</span>
            <small>COMMUNITY</small>
          </span>
        </a>
        <span className="header-tagline">
          A little connection. A shared experience.
        </span>
        <div className="header-account">
          <span className="demo-pill">Demo</span>
          {user && (
            <Notifications
              key={token}
              token={token}
              revision={interactionRevision}
              onExpired={() =>
                signOut('Your session expired. Please sign in again.')
              }
            />
          )}
          {user && (
            <button className="secondary" onClick={() => signOut()}>
              Sign out
            </button>
          )}
        </div>
      </header>
      {checking ? (
        <main className="session-state" role="status">
          <span className="spinner" aria-hidden="true" />
          <h1>Finding your community…</h1>
          <p>Checking your saved session.</p>
        </main>
      ) : token && !user ? (
        <main className="session-state">
          <h1>Let’s reconnect.</h1>
          <p className="error" role="alert">
            {sessionError || 'We could not verify your session.'}
          </p>
          <button onClick={() => setRetry((value) => value + 1)}>
            Retry connection
          </button>
          <button className="secondary" onClick={() => signOut()}>
            Use another account
          </button>
        </main>
      ) : user ? (
        <Feed
          onInteraction={interaction}
          key={token}
          token={token}
          user={user}
          onExpired={() =>
            signOut('Your session expired. Please sign in again.')
          }
        />
      ) : (
        <main className="auth-layout">
          <section className="auth-story">
            <span className="eyebrow">WELCOME TO DOCNOW COMMUNITY</span>
            <h1>
              Shared experiences.
              <br />
              <em>Stronger connections.</em>
            </h1>
            <p className="story-description">
              A thoughtful space to ask everyday questions, share experiences
              and find a little understanding along the way.
            </p>
            <div className="story-conversation" aria-hidden="true">
              <div className="sample-message">
                <span className="avatar">AM</span>
                <div>
                  <strong>A small step counts.</strong>
                  <p>Sometimes, hearing “me too” makes all the difference.</p>
                </div>
              </div>
              <div className="sample-response">
                <span>♡</span> There’s room for your story here.
              </div>
            </div>
            <div className="story-points">
              <span>Thoughtful conversations</span>
              <span>Your privacy matters</span>
            </div>
            <p className="demo-disclaimer">
              Demo community · Generated examples only · Not medical advice
            </p>
          </section>
          <section className="auth-panel" aria-labelledby="auth-title">
            <span className="eyebrow">A SPACE FOR YOU</span>
            <h2 id="auth-title">
              {mode === 'login' ? 'Good to see you.' : 'Make yourself at home.'}
            </h2>
            <p>
              {mode === 'login'
                ? 'Sign in to join the conversation.'
                : 'Create your sample community account.'}
            </p>
            {(sessionError || formError) && (
              <p className="error" role="alert">
                {formError || sessionError}
              </p>
            )}
            <form key={mode} onSubmit={authenticate}>
              {mode === 'register' && (
                <label htmlFor="name">
                  Full name
                  <input
                    id="name"
                    name="name"
                    autoComplete="name"
                    minLength={2}
                    maxLength={80}
                    required
                    disabled={busy}
                  />
                </label>
              )}
              <label htmlFor="email">
                Email address
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  placeholder="you@example.com"
                  required
                  disabled={busy}
                />
              </label>
              <label htmlFor="password">
                Password
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={
                    mode === 'register' ? 'new-password' : 'current-password'
                  }
                  minLength={mode === 'register' ? 10 : 1}
                  maxLength={72}
                  required
                  disabled={busy}
                />
              </label>
              {mode === 'register' && (
                <p className="field-help">
                  At least 10 characters, at most 72 UTF-8 bytes.
                </p>
              )}
              <button className="auth-submit" disabled={busy}>
                {busy
                  ? 'Please wait…'
                  : mode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
              </button>
            </form>
            <p className="auth-switch">
              {mode === 'login'
                ? 'New to the community?'
                : 'Already have an account?'}{' '}
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setMode(mode === 'login' ? 'register' : 'login');
                  setFormError('');
                }}
              >
                {mode === 'login' ? 'Create an account' : 'Sign in instead'}
              </button>
            </p>
            <div className="auth-footnote">
              <span aria-hidden="true">◇</span>
              <p>
                Share only generated examples. Please keep personal health
                records and identifying details out of conversations.
              </p>
            </div>
          </section>
        </main>
      )}
      <footer className="site-footer">
        <span>DocNow Community</span>
        <span>Thoughtful conversations start with respect.</span>
      </footer>
    </>
  );
}

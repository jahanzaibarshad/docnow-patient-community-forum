import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import PostCard from './PostCard.jsx';
import Moderation from './Moderation.jsx';
export function mergePosts(previous, incoming) {
  const unique = new Map(previous.map((post) => [post._id, post]));
  for (const post of incoming) unique.set(post._id, post);
  return [...unique.values()].sort(
    (a, b) =>
      new Date(b.createdAt) - new Date(a.createdAt) ||
      b._id.localeCompare(a._id),
  );
}
function initials(name) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}
export default function Feed({ token, user, onExpired, onInteraction }) {
  const [posts, setPosts] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [hasMore, setHasMore] = useState(true);
  const [round, setRound] = useState(0),
    [showComposer, setShowComposer] = useState(false),
    [notice, setNotice] = useState(''),
    [posting, setPosting] = useState(false),
    [postError, setPostError] = useState('');
  const request = useRef(null),
    generation = useRef(0),
    cursor = useRef(null),
    more = useRef(true),
    problem = useRef(false),
    alive = useRef(false),
    sentinel = useRef(null),
    writing = useRef(false),
    postController = useRef(null),
    refreshButton = useRef(null);
  const expiredCallback = useRef(onExpired);
  useEffect(() => {
    expiredCallback.current = onExpired;
  }, [onExpired]);
  const load = useCallback(async () => {
    if (!alive.current || request.current || !more.current || problem.current)
      return;
    const controller = new AbortController();
    request.current = controller;
    const version = generation.current;
    setLoading(true);
    try {
      const suffix = cursor.current
        ? `&before=${encodeURIComponent(cursor.current)}`
        : '';
      const data = await api(`/posts?limit=20${suffix}`, {
        token,
        signal: controller.signal,
      });
      if (!alive.current || version !== generation.current) return;
      if (
        !Array.isArray(data.posts) ||
        typeof data.pagination?.hasMore !== 'boolean'
      )
        throw new Error('Unexpected feed response. Please retry.');
      if (
        data.pagination.hasMore &&
        (!data.pagination.nextCursor ||
          data.pagination.nextCursor === cursor.current)
      )
        throw new Error('Feed could not advance. Refresh to try again.');
      cursor.current = data.pagination.nextCursor;
      more.current = data.pagination.hasMore;
      setHasMore(more.current);
      setPosts((previous) => mergePosts(previous, data.posts));
    } catch (failure) {
      if (
        !alive.current ||
        version !== generation.current ||
        failure.name === 'AbortError'
      )
        return;
      if (failure.status === 401) expiredCallback.current();
      else {
        problem.current = true;
        setError(failure.message);
      }
    } finally {
      if (
        alive.current &&
        version === generation.current &&
        request.current === controller
      ) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [token]);
  useEffect(() => {
    alive.current = true;
    ++generation.current;
    cursor.current = null;
    more.current = true;
    problem.current = false;
    request.current = null;
    setPosts([]);
    setHasMore(true);
    setError('');
    setLoading(true);
    void load();
    return () => {
      alive.current = false;
      ++generation.current;
      request.current?.abort();
      request.current = null;
      postController.current?.abort();
    };
  }, [load, round]);
  useEffect(() => {
    if (
      loading ||
      error ||
      !hasMore ||
      !sentinel.current ||
      !window.IntersectionObserver
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void load();
      },
      { rootMargin: '0px 0px 240px 0px' },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [loading, error, hasMore, load]);
  useEffect(() => {
    if (window.IntersectionObserver) return;
    const check = () => {
      if (
        sentinel.current &&
        sentinel.current.getBoundingClientRect().top <= window.innerHeight + 240
      )
        void load();
    };
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    check();
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [load, loading, round]);
  function retry() {
    problem.current = false;
    setError('');
    void load();
  }
  async function publish(event) {
    event.preventDefault();
    if (writing.current) return;
    const title = draft.title.trim(),
      body = draft.body.trim();
    if (title.length < 3 || !body) {
      setPostError('Add a title of at least 3 characters and a message.');
      return;
    }
    writing.current = true;
    setPosting(true);
    setPostError('');
    const controller = new AbortController();
    postController.current = controller;
    try {
      await api('/posts', {
        token,
        method: 'POST',
        signal: controller.signal,
        body: { title, body, visibility: draft.visibility },
      });
      if (!alive.current) return;
      setDraft({ title: '', body: '', visibility: 'public' });
      setShowComposer(false);
      setNotice('Your post has been published.');
      setRound((value) => value + 1);
      refreshButton.current?.focus();
    } catch (failure) {
      if (!alive.current || failure.name === 'AbortError') return;
      if (failure.status === 401) onExpired();
      else
        setPostError(
          `${failure.message} Your draft is kept. If delivery is uncertain, close this form and refresh the feed before retrying.`,
        );
    } finally {
      writing.current = false;
      if (alive.current) setPosting(false);
    }
  }
  const [draft, setDraft] = useState({
    title: '',
    body: '',
    visibility: 'public',
  });
  return (
    <div className="community-grid">
      <aside className="left-rail">
        <div className="member-card">
          <div className="avatar large">{initials(user.name)}</div>
          <strong>{user.name}</strong>
          <span>Community member</span>
        </div>
        <nav aria-label="Community navigation">
          <a className="nav-active" href="#feed">
            <span aria-hidden="true">▤</span> Community feed
          </a>
          <a href="#guidelines">
            <span aria-hidden="true">◇</span> Community guidelines
          </a>
        </nav>
        <div className="rail-note">
          <span className="mini-mark" aria-hidden="true">
            ✳
          </span>
          <p>A little understanding can make a big difference.</p>
        </div>
      </aside>
      <main id="feed" className="feed-main">
        {user.role === 'moderator' && (
          <Moderation
            token={token}
            onExpired={onExpired}
            onChanged={() => {
              setRound((value) => value + 1);
              onInteraction?.();
            }}
          />
        )}
        <section className="welcome-banner">
          <div>
            <span className="eyebrow">YOUR COMMUNITY, YOUR SPACE</span>
            <h1>
              Good conversations.
              <br />A little more connection.
            </h1>
            <p>
              Share an everyday experience, ask a question, or simply feel
              heard.
            </p>
          </div>
          <div className="connection-art" aria-hidden="true">
            <span className="art-ring"></span>
            <span className="art-person one">J</span>
            <span className="art-person two">M</span>
            <span className="art-person three">A</span>
            <span className="art-bubble">Together feels better.</span>
          </div>
        </section>
        <section className="composer-card" aria-label="Create a post">
          <div className="composer-intro">
            <div className="avatar">{initials(user.name)}</div>
            <div>
              <strong>Something on your mind?</strong>
              <p>Your experience could help someone feel less alone.</p>
            </div>
          </div>
          {!showComposer ? (
            <button
              className="write-post"
              onClick={() => {
                setShowComposer(true);
                setPostError('');
              }}
            >
              Start a conversation
            </button>
          ) : (
            <form onSubmit={publish} className="post-form">
              <label htmlFor="post-title">
                Post title
                <input
                  id="post-title"
                  autoFocus
                  value={draft.title}
                  onChange={(event) =>
                    setDraft({ ...draft, title: event.target.value })
                  }
                  minLength={3}
                  maxLength={160}
                  required
                  disabled={posting}
                />
              </label>
              <label htmlFor="post-body">
                Your message
                <textarea
                  id="post-body"
                  rows={5}
                  value={draft.body}
                  onChange={(event) =>
                    setDraft({ ...draft, body: event.target.value })
                  }
                  maxLength={5000}
                  required
                  disabled={posting}
                />
              </label>
              <div className="composer-bottom">
                <label htmlFor="post-visibility">
                  Who can see this?
                  <select
                    id="post-visibility"
                    value={draft.visibility}
                    onChange={(event) =>
                      setDraft({ ...draft, visibility: event.target.value })
                    }
                    disabled={posting}
                  >
                    <option value="public">Community members</option>
                    <option value="private">Only me</option>
                  </select>
                </label>
                <span className="char-count">{draft.body.length}/5000</span>
              </div>
              <p className="field-help">
                Use generated examples only. Do not include personal health
                records.
              </p>
              {postError && (
                <p className="error" role="alert">
                  {postError}
                </p>
              )}
              <div className="form-actions">
                <button disabled={posting}>
                  {posting ? 'Publishing…' : 'Publish post'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={posting}
                  onClick={() => setShowComposer(false)}
                >
                  Close composer
                </button>
              </div>
            </form>
          )}
        </section>
        <div className="feed-heading">
          <div>
            <span className="eyebrow">SHARED EXPERIENCES</span>
            <h2>Community feed</h2>
          </div>
          <button
            className="secondary"
            ref={refreshButton}
            disabled={loading || posting}
            onClick={() => {
              setNotice('');
              setRound((value) => value + 1);
            }}
          >
            Refresh feed
          </button>
        </div>
        {notice && (
          <p className="success-notice" role="status">
            {notice}
          </p>
        )}
        <p className="feed-description">
          Newest conversations first. Public posts and your own private notes.
        </p>
        <div
          className="post-list"
          aria-label="Community posts"
          aria-busy={loading}
        >
          {posts.map((post) => (
            <PostCard
              key={post._id}
              post={post}
              token={token}
              user={user}
              onExpired={onExpired}
              onInteraction={onInteraction}
            />
          ))}
        </div>
        {!loading && !error && posts.length === 0 && (
          <section className="empty-state">
            <span aria-hidden="true">☷</span>
            <h3>A fresh start for the community.</h3>
            <p>No posts yet. Start the first thoughtful conversation.</p>
            <button className="secondary" onClick={() => setShowComposer(true)}>
              Write the first post
            </button>
          </section>
        )}
        {error && (
          <div className="feed-error" role="alert">
            <strong>We couldn’t load these conversations.</strong>
            <p>{error}</p>
            <button className="secondary" onClick={retry}>
              Retry feed
            </button>
          </div>
        )}
        {loading && (
          <div className="loading-state" role="status">
            <span className="spinner" aria-hidden="true" />
            {posts.length
              ? 'Finding more conversations…'
              : 'Loading your community…'}
          </div>
        )}
        {!loading && !error && !hasMore && posts.length > 0 && (
          <p className="end-state">
            You’re all caught up. More conversations begin with you.
          </p>
        )}
        <div
          ref={sentinel}
          className="feed-sentinel"
          data-testid="feed-sentinel"
          aria-hidden="true"
        />
      </main>
      <aside className="right-rail" id="guidelines">
        <section className="guidelines-card">
          <div className="card-icon" aria-hidden="true">
            ♡
          </div>
          <h2>A space built on kindness.</h2>
          <p>Small reminders for better conversations.</p>
          <ul>
            <li>
              <strong>Be thoughtful.</strong>
              <span>Different experiences deserve respect.</span>
            </li>
            <li>
              <strong>Keep it private.</strong>
              <span>Skip names, records and identifying details.</span>
            </li>
            <li>
              <strong>Share experiences.</strong>
              <span>Peer conversations aren’t medical advice.</span>
            </li>
          </ul>
        </section>
        <section className="demo-card">
          <span className="demo-badge">SAMPLE COMMUNITY</span>
          <h3>Made for learning.</h3>
          <p>
            This is a demo using generated data. For urgent health concerns,
            contact a qualified professional or local emergency services.
          </p>
        </section>
        <p className="rail-footer">
          DocNow Community
          <br />A place to connect, not a clinical service.
        </p>
      </aside>
    </div>
  );
}

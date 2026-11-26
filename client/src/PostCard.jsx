import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
const ordered = (rows) =>
  [...new Map(rows.map((row) => [row._id, row])).values()].sort(
    (a, b) =>
      new Date(a.createdAt) - new Date(b.createdAt) ||
      a._id.localeCompare(b._id),
  );
export default function PostCard({
  post,
  token,
  user,
  onExpired,
  onInteraction,
}) {
  const [liked, setLiked] = useState(Boolean(post.liked)),
    [count, setCount] = useState(post.likeCount || 0),
    [replyCount, setReplyCount] = useState(post.replyCount || 0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [open, setOpen] = useState(false),
    [replies, setReplies] = useState([]),
    [loading, setLoading] = useState(false),
    [hasMore, setHasMore] = useState(false),
    [replyError, setReplyError] = useState(''),
    [text, setText] = useState(''),
    [sending, setSending] = useState(false);
  const [reporting, setReporting] = useState(false),
    [reported, setReported] = useState(false),
    [reportBusy, setReportBusy] = useState(false),
    [reason, setReason] = useState('privacy'),
    [detail, setDetail] = useState('');
  const alive = useRef(false),
    controllers = useRef(new Set()),
    likeLock = useRef(false),
    replyLock = useRef(false),
    reportLock = useRef(false),
    readLock = useRef(false),
    page = useRef(1),
    attempt = useRef(null),
    loaded = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const controller of controllers.current) controller.abort();
      controllers.current.clear();
    };
  }, []);
  useEffect(() => {
    if (!likeLock.current) {
      setLiked(Boolean(post.liked));
      setCount(post.likeCount || 0);
    }
    setReplyCount(post.replyCount || 0);
  }, [post.liked, post.likeCount, post.replyCount]);
  async function call(path, options = {}) {
    const controller = new AbortController();
    controllers.current.add(controller);
    try {
      return await api(path, { token, signal: controller.signal, ...options });
    } finally {
      controllers.current.delete(controller);
    }
  }
  const failure = (err, setter) => {
    if (!alive.current || err.name === 'AbortError') return;
    if (err.status === 401) onExpired();
    else setter(err.message);
  };
  async function toggleLike() {
    if (likeLock.current) return;
    likeLock.current = true;
    setBusy(true);
    setError('');
    try {
      const data = await call(`/posts/${post._id}/like`, {
        method: liked ? 'DELETE' : 'PUT',
      });
      if (alive.current) {
        setLiked(data.liked);
        setCount(data.likeCount);
        onInteraction?.();
      }
    } catch (err) {
      failure(err, setError);
    } finally {
      likeLock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function loadReplies(reset = false) {
    if (readLock.current || replyLock.current) return;
    readLock.current = true;
    setLoading(true);
    setReplyError('');
    const target = reset ? 1 : page.current;
    try {
      const data = await call(
        `/posts/${post._id}/replies?page=${target}&limit=20`,
      );
      if (!alive.current) return;
      setReplies((previous) =>
        ordered([...(reset ? [] : previous), ...data.replies]),
      );
      setReplyCount(data.pagination.total);
      setHasMore(data.pagination.hasMore);
      page.current = target + 1;
      loaded.current = true;
    } catch (err) {
      failure(err, setReplyError);
    } finally {
      readLock.current = false;
      if (alive.current) setLoading(false);
    }
  }
  function toggleReplies() {
    const next = !open;
    setOpen(next);
    if (next && !loaded.current) void loadReplies(true);
  }
  async function send(event) {
    event.preventDefault();
    const body = text.trim();
    if (!body || replyLock.current || readLock.current) return;
    replyLock.current = true;
    setSending(true);
    setReplyError('');
    if (attempt.current?.body !== body)
      attempt.current = { body, clientReplyId: crypto.randomUUID() };
    try {
      const data = await call(`/posts/${post._id}/replies`, {
        method: 'POST',
        body: attempt.current,
      });
      if (!alive.current) return;
      setReplies((previous) =>
        ordered([
          ...previous,
          { ...data.reply, author: { _id: user.id, name: user.name } },
        ]),
      );
      setReplyCount(data.replyCount);
      setText('');
      attempt.current = null;
      onInteraction?.();
    } catch (err) {
      failure(err, setReplyError);
    } finally {
      replyLock.current = false;
      if (alive.current) setSending(false);
    }
  }
  async function report(event) {
    event.preventDefault();
    if (reportLock.current) return;
    reportLock.current = true;
    setReportBusy(true);
    setError('');
    try {
      await call(`/posts/${post._id}/reports`, {
        method: 'POST',
        body: { reason, detail },
      });
      if (alive.current) {
        setReported(true);
        setReporting(false);
      }
    } catch (err) {
      failure(err, setError);
    } finally {
      reportLock.current = false;
      if (alive.current) setReportBusy(false);
    }
  }
  return (
    <article className="post-card" id={`post-${post._id}`}>
      <div className="post-meta">
        <span className="avatar">
          {initials(post.author?.name || 'Community member')}
        </span>
        <div>
          <strong>{post.author?.name || 'Community member'}</strong>
          <time dateTime={post.createdAt}>
            {new Date(post.createdAt).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </time>
        </div>
        <span
          className={`visibility ${post.visibility === 'private' ? 'private' : ''}`}
        >
          {post.visibility === 'private' ? 'Only you' : 'Community'}
        </span>
      </div>
      <h3>{post.title}</h3>
      <p className="post-body">{post.body}</p>
      <div className="post-actions">
        <button
          className={`interaction-button ${liked ? 'is-liked' : ''}`}
          aria-pressed={liked}
          aria-label={`${liked ? 'Unlike' : 'Like'} ${post.title}`}
          disabled={busy}
          onClick={toggleLike}
        >
          <span aria-hidden="true">{liked ? '♥' : '♡'}</span>
          <span>
            {count} {count === 1 ? 'like' : 'likes'}
          </span>
        </button>
        <button
          className="interaction-button"
          aria-expanded={open}
          onClick={toggleReplies}
        >
          <span aria-hidden="true">☷</span>Replies ({replyCount})
        </button>
        <button
          className="text-button report-toggle"
          disabled={reported}
          onClick={() => setReporting((value) => !value)}
        >
          {reported ? 'Reported' : 'Report post'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {reported && (
        <p className="field-help" role="status">
          Report sent for moderator review.
        </p>
      )}
      {reporting && (
        <form className="report-form" onSubmit={report}>
          <h4>Report this post</h4>
          <label>
            Reason
            <select
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={reportBusy}
            >
              <option value="privacy">Personal information</option>
              <option value="harmful">Harmful content</option>
              <option value="spam">Spam</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            Details (optional)
            <textarea
              value={detail}
              onChange={(event) => setDetail(event.target.value)}
              maxLength={500}
              rows={2}
              disabled={reportBusy}
            />
          </label>
          <div className="form-actions">
            <button disabled={reportBusy}>
              {reportBusy ? 'Sending report…' : 'Send report'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={reportBusy}
              onClick={() => setReporting(false)}
            >
              Cancel report
            </button>
          </div>
        </form>
      )}
      {open && (
        <section
          className="replies-panel"
          aria-label={`Replies to ${post.title}`}
        >
          <div className="replies-heading">
            <h4>Conversation</h4>
            <button
              className="text-button"
              disabled={loading || sending}
              onClick={() => loadReplies(true)}
            >
              Refresh replies
            </button>
          </div>
          {replies.length === 0 && !loading && !replyError && (
            <p className="field-help">
              No replies yet. Add a thoughtful response.
            </p>
          )}
          <ol className="reply-list">
            {replies.map((reply) => (
              <li key={reply._id}>
                <div className="reply-meta">
                  <strong>{reply.author?.name || 'Community member'}</strong>
                  <time dateTime={reply.createdAt}>
                    {new Date(reply.createdAt).toLocaleString()}
                  </time>
                </div>
                <p>{reply.body}</p>
              </li>
            ))}
          </ol>
          {loading && (
            <p role="status" className="field-help">
              Loading replies…
            </p>
          )}
          {hasMore && (
            <button
              className="secondary"
              disabled={loading || sending}
              onClick={() => loadReplies()}
            >
              Load more replies
            </button>
          )}
          {replyError && (
            <div className="error" role="alert">
              <p>{replyError}</p>
              <button
                type="button"
                className="secondary"
                disabled={loading || sending}
                onClick={() => loadReplies(!loaded.current)}
              >
                Retry replies
              </button>
            </div>
          )}
          <form className="reply-form" onSubmit={send}>
            <label>
              Your reply
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={2000}
                rows={3}
                required
                disabled={sending}
                placeholder="Share a kind, generated example…"
              />
            </label>
            <div className="composer-bottom">
              <span className="field-help">
                {text.length}/2000 · Keep personal details private.
              </span>
              <button disabled={sending || loading || !text.trim()}>
                {sending ? 'Sending…' : 'Send reply'}
              </button>
            </div>
          </form>
        </section>
      )}
    </article>
  );
}

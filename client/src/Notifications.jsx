import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
export default function Notifications({ token, onExpired, revision = 0 }) {
  const [open, setOpen] = useState(false),
    [data, setData] = useState(null),
    [page, setPage] = useState(1),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false),
    [marking, setMarking] = useState(false);
  const alive = useRef(false),
    controller = useRef(null),
    version = useRef(0),
    currentPage = useRef(page),
    markRequest = useRef(null),
    readLock = useRef(false),
    refresh = useRef(null),
    expire = useRef(onExpired);
  useEffect(() => {
    expire.current = onExpired;
  }, [onExpired]);
  useEffect(() => {
    alive.current = true;
    currentPage.current = page;
    let timer,
      stopped = false;
    async function load() {
      if (
        stopped ||
        document.visibilityState === 'hidden' ||
        controller.current
      )
        return;
      const request = new AbortController();
      controller.current = request;
      const generation = ++version.current;
      setLoading(true);
      try {
        const result = await api(
          `/notifications?page=${currentPage.current}&limit=20`,
          { token, signal: request.signal },
        );
        if (alive.current && generation === version.current) {
          setData(result);
          setError('');
        }
      } catch (err) {
        if (alive.current && err.name !== 'AbortError') {
          if (err.status === 401) expire.current();
          else setError(err.message);
        }
      } finally {
        if (controller.current === request) controller.current = null;
        if (alive.current && generation === version.current) setLoading(false);
      }
    }
    refresh.current = load;
    const schedule = () => {
      clearTimeout(timer);
      if (!stopped && document.visibilityState !== 'hidden')
        timer = setTimeout(async () => {
          await load();
          schedule();
        }, 30000);
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') {
        clearTimeout(timer);
        ++version.current;
        controller.current?.abort();
        controller.current = null;
        setLoading(false);
      } else {
        void load();
        schedule();
      }
    };
    void load();
    schedule();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      stopped = true;
      alive.current = false;
      ++version.current;
      clearTimeout(timer);
      controller.current?.abort();
      controller.current = null;
      markRequest.current?.abort();
      document.removeEventListener('visibilitychange', visibility);
      refresh.current = null;
    };
  }, [token, page, revision]);
  useEffect(() => {
    if (!open) return;
    const close = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);
  async function mark() {
    if (readLock.current) return;
    const ids =
      data?.notifications.filter((row) => !row.readAt).map((row) => row._id) ||
      [];
    if (!ids.length) return;
    readLock.current = true;
    setMarking(true);
    const request = new AbortController();
    markRequest.current = request;
    try {
      await api('/notifications/read', {
        token,
        signal: request.signal,
        method: 'PATCH',
        body: { ids },
      });
      if (alive.current && !request.signal.aborted) {
        ++version.current;
        controller.current?.abort();
        controller.current = null;
        setLoading(false);
        setData((previous) =>
          previous
            ? {
                ...previous,
                unreadCount: Math.max(0, previous.unreadCount - ids.length),
                notifications: previous.notifications.map((row) =>
                  ids.includes(row._id)
                    ? { ...row, readAt: new Date().toISOString() }
                    : row,
                ),
              }
            : previous,
        );
        void refresh.current?.();
      }
    } catch (err) {
      if (alive.current && err.name !== 'AbortError') {
        if (err.status === 401) expire.current();
        else setError(err.message);
      }
    } finally {
      readLock.current = false;
      if (alive.current) setMarking(false);
    }
  }
  return (
    <div className="notifications">
      <button
        className="notification-button secondary"
        aria-label={`Notifications, ${data?.unreadCount || 0} unread`}
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
          if (!open) void refresh.current?.();
        }}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9Z" />
          <path d="M9 21h6" />
        </svg>
        <span className="notification-label">Notifications</span>
        {Boolean(data?.unreadCount) && (
          <span className="notification-badge">
            {data.unreadCount > 99 ? '99+' : data.unreadCount}
          </span>
        )}
      </button>
      {open && (
        <section className="notification-panel" aria-label="Notifications">
          <div className="replies-heading">
            <h2>Notifications</h2>
            <button className="text-button" onClick={() => setOpen(false)}>
              Close notifications
            </button>
          </div>
          <p className="field-help">
            New likes and replies to your posts. Updates every 30 seconds while
            this tab is visible.
          </p>
          {loading && !data && <p role="status">Loading notifications…</p>}
          {error && (
            <div className="error" role="alert">
              <p>{error}</p>
              <button className="secondary" onClick={() => refresh.current?.()}>
                Retry notifications
              </button>
            </div>
          )}
          {data?.notifications.length === 0 && !loading && (
            <p>No interactions yet. New replies and likes will appear here.</p>
          )}
          <ol className="notification-list">
            {data?.notifications.map((row) => (
              <li key={row._id} className={row.readAt ? '' : 'unread'}>
                <p>
                  <strong>{row.actorName}</strong>{' '}
                  {row.type === 'reply' ? 'replied to' : 'liked'} your post
                </p>
                <span>{row.title}</span>
                <time dateTime={row.createdAt}>
                  {new Date(row.createdAt).toLocaleString()}
                </time>
                {!row.readAt && <small>Unread</small>}
              </li>
            ))}
          </ol>
          {data && (
            <div className="notification-controls">
              <button
                className="secondary"
                disabled={
                  marking || !data.notifications.some((row) => !row.readAt)
                }
                onClick={mark}
              >
                {marking ? 'Marking…' : 'Mark displayed read'}
              </button>
              <div>
                <button
                  className="text-button"
                  disabled={loading || page <= 1}
                  onClick={() => {
                    setData(null);
                    setPage((value) => value - 1);
                  }}
                >
                  Previous
                </button>
                <span>Page {page}</span>
                <button
                  className="text-button"
                  disabled={loading || !data.pagination.hasMore}
                  onClick={() => {
                    setData(null);
                    setPage((value) => value + 1);
                  }}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

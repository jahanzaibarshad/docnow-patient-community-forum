import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
export default function Moderation({ token, onExpired, onChanged }) {
  const [open, setOpen] = useState(false),
    [data, setData] = useState(null),
    [page, setPage] = useState(1),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(''),
    [revision, setRevision] = useState(0),
    [loading, setLoading] = useState(false),
    [confirm, setConfirm] = useState('');
  const active = useRef(false),
    request = useRef(null),
    write = useRef(null),
    lock = useRef(false),
    expire = useRef(onExpired);
  useEffect(() => {
    expire.current = onExpired;
  }, [onExpired]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      write.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    let current = true;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    api(`/moderation/reports?page=${page}&limit=20`, {
      token,
      signal: controller.signal,
    })
      .then((result) => {
        if (current) setData(result);
      })
      .catch((err) => {
        if (current && err.name !== 'AbortError') {
          if (err.status === 401) expire.current();
          else setError(err.message);
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [open, page, revision, token]);
  async function review(id, action) {
    if (lock.current) return;
    lock.current = true;
    setBusy(id);
    setError('');
    const controller = new AbortController();
    write.current = controller;
    try {
      await api(`/moderation/reports/${id}`, {
        token,
        signal: controller.signal,
        method: 'PATCH',
        body: { action },
      });
      if (active.current) {
        setConfirm('');
        setRevision((value) => value + 1);
        onChanged?.();
      }
    } catch (err) {
      if (active.current && err.name !== 'AbortError') {
        if (err.status === 401) expire.current();
        else setError(err.message);
      }
    } finally {
      lock.current = false;
      if (active.current) setBusy('');
    }
  }
  return (
    <section className="moderation-card">
      <button
        className="secondary"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        Moderator review
      </button>
      {open && (
        <div>
          <h2>Reported posts</h2>
          <p className="field-help">
            Only privately provisioned moderators can review reports. Hiding
            removes a post and its interactions from member views without
            deleting records.
          </p>
          {loading && <p role="status">Loading reports…</p>}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {!loading && data?.reports.length === 0 && (
            <p>No reports awaiting review.</p>
          )}
          <div className="report-list">
            {data?.reports.map((report) => (
              <article key={report._id}>
                <strong>{report.reason}</strong>
                <h3>{report.post?.title || 'Unavailable post'}</h3>
                <p>{report.post?.body}</p>
                <p className="field-help">
                  Reported by {report.reporter?.name || 'Member'}
                  {report.detail ? `: ${report.detail}` : ''}
                </p>
                <div className="form-actions">
                  <button
                    className="secondary"
                    disabled={Boolean(busy)}
                    onClick={() => review(report._id, 'dismiss')}
                  >
                    Dismiss report
                  </button>
                  {confirm === report._id ? (
                    <>
                      <button
                        disabled={Boolean(busy)}
                        onClick={() => review(report._id, 'hide')}
                      >
                        {busy === report._id ? 'Hiding…' : 'Confirm hide'}
                      </button>
                      <button
                        className="text-button"
                        onClick={() => setConfirm('')}
                      >
                        Cancel hide
                      </button>
                    </>
                  ) : (
                    <button
                      disabled={Boolean(busy)}
                      onClick={() => setConfirm(report._id)}
                    >
                      Hide post
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          {data && (
            <div className="notification-controls">
              <button
                className="text-button"
                disabled={loading || page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous reports
              </button>
              <button
                className="text-button"
                disabled={loading || !data.pagination.hasMore}
                onClick={() => setPage((value) => value + 1)}
              >
                Next reports
              </button>
              <button
                className="text-button"
                disabled={loading}
                onClick={() => setRevision((value) => value + 1)}
              >
                Refresh reports
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PostCard from '../PostCard.jsx';
import Notifications from '../Notifications.jsx';
import Moderation from '../Moderation.jsx';
import { api } from '../api.js';
vi.mock('../api.js', () => ({ api: vi.fn() }));
const user = { id: 'alice', name: 'Alice Demo' };
const post = {
  _id: 'post',
  title: 'Generated discussion',
  body: 'Sample body',
  visibility: 'public',
  author: { name: 'Bob Demo' },
  createdAt: '2026-11-26T10:00:00Z',
  liked: false,
  likeCount: 0,
  replyCount: 0,
};
const reply = {
  _id: 'reply',
  post: 'post',
  body: 'Generated response',
  author: { name: 'Bob Demo' },
  createdAt: '2026-11-26T10:01:00Z',
};
const replyPage = (rows = [], hasMore = false) => ({
  replies: rows,
  pagination: { total: rows.length, hasMore },
});
const preview = (props = {}) =>
  render(
    <PostCard
      post={post}
      token="token"
      user={user}
      onExpired={vi.fn()}
      {...props}
    />,
  );
const notification = {
  _id: 'notice',
  post: 'post',
  type: 'reply',
  title: 'Generated discussion',
  actorName: 'Bob Demo',
  readAt: null,
  createdAt: '2026-11-26T10:01:00Z',
};
const notices = (unreadCount = 1, rows = [notification]) => ({
  notifications: rows,
  unreadCount,
  pagination: { page: 1, limit: 20, total: rows.length, hasMore: false },
});
beforeEach(() => api.mockReset());
describe('Post interactions', () => {
  it('waits for pending history before allowing a reply submission', async () => {
    let finish;
    api.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    preview();
    const keyboard = userEvent.setup();
    await keyboard.click(screen.getByRole('button', { name: 'Replies (0)' }));
    await keyboard.type(
      screen.getByLabelText('Your reply'),
      'Waiting generated response',
    );
    expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
    expect(api).toHaveBeenCalledTimes(1);
    await act(async () => finish(replyPage()));
    expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled();
  });
  it('toggles like state/count using server responses and prevents duplicate clicks', async () => {
    let finish;
    api
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValueOnce({ liked: false, likeCount: 0 });
    preview();
    const keyboard = userEvent.setup();
    await keyboard.click(
      screen.getByRole('button', { name: 'Like Generated discussion' }),
    );
    expect(
      screen.getByRole('button', { name: 'Like Generated discussion' }),
    ).toBeDisabled();
    await act(async () => finish({ liked: true, likeCount: 1 }));
    expect(
      screen.getByRole('button', { name: 'Unlike Generated discussion' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('1 like')).toBeInTheDocument();
    await keyboard.click(
      screen.getByRole('button', { name: 'Unlike Generated discussion' }),
    );
    await screen.findByText('0 likes');
    expect(api.mock.calls.map(([, options]) => options.method)).toEqual([
      'PUT',
      'DELETE',
    ]);
  });
  it('shows denied-like errors without inventing a changed count', async () => {
    api.mockRejectedValueOnce(
      Object.assign(new Error('Post not found.'), { status: 404 }),
    );
    preview();
    await userEvent.click(
      screen.getByRole('button', { name: 'Like Generated discussion' }),
    );
    await screen.findByText('Post not found.');
    expect(screen.getByText('0 likes')).toBeInTheDocument();
  });
  it('loads and pages replies, merges a successful submitted reply and updates count', async () => {
    api
      .mockResolvedValueOnce(replyPage([reply], true))
      .mockResolvedValueOnce(
        replyPage([{ ...reply, _id: 'second', body: 'Second sample' }]),
      )
      .mockResolvedValueOnce({
        reply: {
          ...reply,
          _id: 'own',
          body: 'My generated response',
          author: 'alice',
        },
        replyCount: 3,
      });
    preview();
    const keyboard = userEvent.setup();
    await keyboard.click(screen.getByRole('button', { name: 'Replies (0)' }));
    await screen.findByText('Generated response');
    await keyboard.click(
      screen.getByRole('button', { name: 'Load more replies' }),
    );
    await screen.findByText('Second sample');
    expect(api.mock.calls[1][0]).toBe('/posts/post/replies?page=2&limit=20');
    await keyboard.type(
      screen.getByLabelText('Your reply'),
      'My generated response',
    );
    await keyboard.click(screen.getByRole('button', { name: 'Send reply' }));
    await screen.findByText('My generated response');
    expect(
      screen.getByRole('button', { name: 'Replies (3)' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Your reply')).toHaveValue('');
    expect(api.mock.calls[2][1].body.clientReplyId).toMatch(/^[a-f\d-]{36}$/);
  });
  it('keeps text and reuses reply UUID after uncertain delivery', async () => {
    api
      .mockResolvedValueOnce(replyPage())
      .mockRejectedValueOnce(new Error('Delivery interrupted'))
      .mockResolvedValueOnce({
        reply: { ...reply, body: 'Keep this response' },
        replyCount: 1,
      });
    preview();
    const keyboard = userEvent.setup();
    await keyboard.click(screen.getByRole('button', { name: 'Replies (0)' }));
    await screen.findByText('No replies yet. Add a thoughtful response.');
    await keyboard.type(
      screen.getByLabelText('Your reply'),
      'Keep this response',
    );
    await keyboard.click(screen.getByRole('button', { name: 'Send reply' }));
    await screen.findByText('Delivery interrupted');
    const attempted = api.mock.calls[1][1].body.clientReplyId;
    expect(screen.getByLabelText('Your reply')).toHaveValue(
      'Keep this response',
    );
    await keyboard.click(screen.getByRole('button', { name: 'Send reply' }));
    await screen.findByText('Keep this response');
    expect(api.mock.calls[2][1].body.clientReplyId).toBe(attempted);
  });
  it('submits a report without exposing a moderator action', async () => {
    api.mockResolvedValueOnce({ report: { id: 'report', status: 'open' } });
    preview();
    const keyboard = userEvent.setup();
    await keyboard.click(screen.getByRole('button', { name: 'Report post' }));
    await keyboard.selectOptions(screen.getByLabelText('Reason'), 'spam');
    await keyboard.click(screen.getByRole('button', { name: 'Send report' }));
    await screen.findByText('Report sent for moderator review.');
    expect(api).toHaveBeenCalledWith(
      '/posts/post/reports',
      expect.objectContaining({ body: { reason: 'spam', detail: '' } }),
    );
    expect(screen.queryByText('Hide post')).not.toBeInTheDocument();
  });
  it('expires invalid sessions rather than completing interactions', async () => {
    const expired = vi.fn();
    api.mockRejectedValueOnce(
      Object.assign(new Error('Expired'), { status: 401 }),
    );
    preview({ onExpired: expired });
    await userEvent.click(
      screen.getByRole('button', { name: 'Like Generated discussion' }),
    );
    expect(expired).toHaveBeenCalledTimes(1);
  });
});
describe('Notification badge and lifecycle', () => {
  it('shows unread count and marks only displayed unread notification IDs', async () => {
    let read = false;
    api.mockImplementation(async (path) => {
      if (path === '/notifications/read') {
        read = true;
        return { updated: 1 };
      }
      return read
        ? notices(2, [{ ...notification, readAt: '2026-11-26T11:00:00Z' }])
        : notices(3);
    });
    render(<Notifications token="token" onExpired={vi.fn()} />);
    const keyboard = userEvent.setup();
    await screen.findByRole('button', { name: 'Notifications, 3 unread' });
    await keyboard.click(
      screen.getByRole('button', { name: 'Notifications, 3 unread' }),
    );
    await screen.findByText('Generated discussion');
    await keyboard.click(
      screen.getByRole('button', { name: 'Mark displayed read' }),
    );
    await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    expect(api).toHaveBeenCalledWith(
      '/notifications/read',
      expect.objectContaining({ method: 'PATCH', body: { ids: ['notice'] } }),
    );
  });
  it('polls once per interval, pauses hidden tabs and cleans up on unmount', async () => {
    vi.useFakeTimers();
    let state = 'visible';
    const original = Object.getOwnPropertyDescriptor(
      document,
      'visibilityState',
    );
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => state,
    });
    api.mockResolvedValue(notices());
    try {
      let view;
      await act(async () => {
        view = render(<Notifications token="token" onExpired={vi.fn()} />);
      });
      expect(api).toHaveBeenCalledTimes(1);
      await act(async () => vi.advanceTimersByTimeAsync(30000));
      expect(api).toHaveBeenCalledTimes(2);
      await act(async () => {
        state = 'hidden';
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await act(async () => vi.advanceTimersByTimeAsync(60000));
      expect(api).toHaveBeenCalledTimes(2);
      await act(async () => {
        state = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(api).toHaveBeenCalledTimes(3);
      view.unmount();
      await act(async () => vi.advanceTimersByTimeAsync(60000));
      expect(api).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
      if (original)
        Object.defineProperty(document, 'visibilityState', original);
      else delete document.visibilityState;
    }
  });
  it('does not overlap pending polls or accept a late result after unmount', async () => {
    let finish;
    api.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(<Notifications token="token" onExpired={vi.fn()} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Notifications, 0 unread' }),
    );
    expect(api).toHaveBeenCalledTimes(1);
    const signal = api.mock.calls[0][1].signal;
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => finish(notices()));
  });
  it('shows retryable notification errors', async () => {
    api
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue(notices(0, []));
    render(<Notifications token="token" onExpired={vi.fn()} />);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    await userEvent.click(
      screen.getByRole('button', { name: 'Notifications, 0 unread' }),
    );
    await screen.findByText(
      'No interactions yet. New replies and likes will appear here.',
    );
  });
});
describe('Moderator UI', () => {
  it('requires hide confirmation and refreshes the reviewed queue', async () => {
    const report = {
      _id: 'report',
      reason: 'spam',
      post: { title: 'Reported sample', body: 'Generated content' },
      detail: 'Generated report',
    };
    api
      .mockResolvedValueOnce({
        reports: [report],
        pagination: { hasMore: false },
      })
      .mockResolvedValueOnce({ report: { status: 'hidden' } })
      .mockResolvedValueOnce({ reports: [], pagination: { hasMore: false } });
    const changed = vi.fn();
    render(
      <Moderation token="token" onExpired={vi.fn()} onChanged={changed} />,
    );
    const keyboard = userEvent.setup();
    await keyboard.click(
      screen.getByRole('button', { name: 'Moderator review' }),
    );
    await screen.findByText('Reported sample');
    await keyboard.click(screen.getByRole('button', { name: 'Hide post' }));
    expect(api).toHaveBeenCalledTimes(1);
    await keyboard.click(screen.getByRole('button', { name: 'Confirm hide' }));
    await screen.findByText('No reports awaiting review.');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith(
      '/moderation/reports/report',
      expect.objectContaining({ body: { action: 'hide' } }),
    );
  });
});

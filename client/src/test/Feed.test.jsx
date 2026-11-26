import React, { StrictMode } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Feed from '../Feed.jsx';
import { api } from '../api.js';
import { observers } from './setup.js';
vi.mock('../api.js', () => ({ api: vi.fn() }));
const user = { id: 'alice', name: 'Alice Demo' };
const post = (id, title = `Sample post ${id}`) => ({
  _id: String(id),
  title,
  body: 'Generated discussion.',
  visibility: 'public',
  author: { _id: 'bob', name: 'Bob Demo' },
  createdAt: `2026-11-0${id}T10:00:00Z`,
});
const page = (posts, hasMore = false, nextCursor = null) => ({
  posts,
  pagination: { hasMore, nextCursor },
});
const preview = (onExpired = vi.fn()) =>
  render(<Feed token="sample-token" user={user} onExpired={onExpired} />);
const bottom = async () =>
  act(async () => {
    observers
      .filter((observer) => !observer.disconnected)
      .forEach((observer) => observer.trigger());
  });
beforeEach(() => {
  api.mockReset();
  api.mockResolvedValue(page([post(2), post(1)]));
});
describe('Infinite community feed', () => {
  it('shows newest-first posts and supplies the JWT', async () => {
    preview();
    await screen.findByText('Sample post 2');
    expect(
      screen
        .getAllByRole('article')
        .map((node) => node.querySelector('h3').textContent),
    ).toEqual(['Sample post 2', 'Sample post 1']);
    expect(api).toHaveBeenCalledWith(
      '/posts?limit=20',
      expect.objectContaining({ token: 'sample-token' }),
    );
    expect(
      screen.queryByRole('button', { name: /load more/i }),
    ).not.toBeInTheDocument();
  });
  it('fetches next pages automatically once per request, deduplicates and stops at end', async () => {
    let finish;
    api
      .mockResolvedValueOnce(page([post(3), post(2)], true, '2'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    preview();
    await screen.findByText('Sample post 3');
    await bottom();
    await bottom();
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[1][0]).toBe('/posts?limit=20&before=2');
    await act(async () => finish(page([post(2), post(1)])));
    expect(screen.getAllByRole('article')).toHaveLength(3);
    await bottom();
    expect(api).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/all caught up/)).toBeInTheDocument();
  });
  it('retains existing posts on next-page error and retries the same cursor', async () => {
    api
      .mockResolvedValueOnce(page([post(2)], true, '2'))
      .mockRejectedValueOnce(new Error('Network issue'))
      .mockResolvedValueOnce(page([post(1)]));
    preview();
    await screen.findByText('Sample post 2');
    await bottom();
    await screen.findByText('Network issue');
    expect(screen.getByText('Sample post 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry feed' }));
    await screen.findByText('Sample post 1');
    expect(api.mock.calls[2][0]).toBe(api.mock.calls[1][0]);
  });
  it('shows initial errors and recovers to empty state', async () => {
    api
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce(page([]));
    preview();
    await screen.findByText('Offline');
    await userEvent.click(screen.getByRole('button', { name: 'Retry feed' }));
    await screen.findByText('A fresh start for the community.');
  });
  it('expires the session on API 401', async () => {
    const expire = vi.fn();
    api.mockRejectedValueOnce(
      Object.assign(new Error('Expired'), { status: 401 }),
    );
    preview(expire);
    await act(async () => {});
    expect(expire).toHaveBeenCalledTimes(1);
  });
  it('publishes a private post then refreshes from the first page', async () => {
    api
      .mockResolvedValueOnce(page([]))
      .mockResolvedValueOnce({ post: post(3) })
      .mockResolvedValueOnce(page([{ ...post(3), visibility: 'private' }]));
    preview();
    await screen.findByText('A fresh start for the community.');
    const keyboard = userEvent.setup();
    await keyboard.click(
      screen.getByRole('button', { name: 'Start a conversation' }),
    );
    await keyboard.type(
      screen.getByLabelText('Post title'),
      'Generated private note',
    );
    await keyboard.type(
      screen.getByLabelText('Your message'),
      'Private sample experience.',
    );
    await keyboard.selectOptions(
      screen.getByLabelText('Who can see this?'),
      'private',
    );
    await keyboard.click(screen.getByRole('button', { name: 'Publish post' }));
    await screen.findByText('Only you');
    expect(api).toHaveBeenCalledWith(
      '/posts',
      expect.objectContaining({
        method: 'POST',
        body: {
          title: 'Generated private note',
          body: 'Private sample experience.',
          visibility: 'private',
        },
      }),
    );
    expect(api.mock.calls[2][0]).toBe('/posts?limit=20');
    expect(
      screen.getByText('Your post has been published.'),
    ).toBeInTheDocument();
  });
  it('preserves failed drafts across closing/reopening the composer', async () => {
    api
      .mockResolvedValueOnce(page([]))
      .mockRejectedValueOnce(new Error('Connection interrupted'));
    preview();
    await screen.findByText('A fresh start for the community.');
    const keyboard = userEvent.setup();
    await keyboard.click(
      screen.getByRole('button', { name: 'Start a conversation' }),
    );
    await keyboard.type(screen.getByLabelText('Post title'), 'Keep my draft');
    await keyboard.type(screen.getByLabelText('Your message'), 'Sample text.');
    await keyboard.click(screen.getByRole('button', { name: 'Publish post' }));
    await screen.findByRole('alert');
    await keyboard.click(
      screen.getByRole('button', { name: 'Close composer' }),
    );
    await keyboard.click(
      screen.getByRole('button', { name: 'Start a conversation' }),
    );
    expect(screen.getByLabelText('Post title')).toHaveValue('Keep my draft');
  });
  it('aborts requests and ignores stale responses on Strict Mode remount', async () => {
    let stale;
    api
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            stale = resolve;
          }),
      )
      .mockResolvedValueOnce(page([post(2)]));
    const view = render(
      <StrictMode>
        <Feed token="sample-token" user={user} onExpired={vi.fn()} />
      </StrictMode>,
    );
    await screen.findByText('Sample post 2');
    await act(async () => stale(page([post(1)])));
    expect(screen.queryByText('Sample post 1')).not.toBeInTheDocument();
    expect(api.mock.calls[0][1].signal.aborted).toBe(true);
    view.unmount();
  });
  it('aborts an in-flight request when unmounted', async () => {
    let finish;
    api.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = preview();
    const signal = api.mock.calls[0][1].signal;
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => finish(page([post(1)])));
  });
  it('disconnects observers on unmount', async () => {
    api.mockResolvedValueOnce(page([post(2)], true, '2'));
    const view = preview();
    await screen.findByText('Sample post 2');
    view.unmount();
    expect(observers.every((observer) => observer.disconnected)).toBe(true);
  });
  it('blocks a nonadvancing cursor rather than looping', async () => {
    api
      .mockResolvedValueOnce(page([post(2)], true, '2'))
      .mockResolvedValueOnce(page([post(2)], true, '2'));
    preview();
    await screen.findByText('Sample post 2');
    await bottom();
    await screen.findByText('Feed could not advance. Refresh to try again.');
    await bottom();
    expect(api).toHaveBeenCalledTimes(2);
  });
  it('renders untrusted content as text', async () => {
    api.mockResolvedValue(page([post(1, '<img src=x onerror=alert(1)>')]));
    const view = preview();
    await screen.findByText('<img src=x onerror=alert(1)>');
    expect(view.container.querySelector('article img')).toBeNull();
  });
});

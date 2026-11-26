import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { api } from '../api.js';
import { SESSION_KEY } from '../session.js';
vi.mock('../api.js', () => ({ api: vi.fn() }));
vi.mock('../Notifications.jsx', () => ({ default: () => null }));
const user = { id: 'alice', name: 'Alice Demo', email: 'alice@example.test' };
const empty = { posts: [], pagination: { hasMore: false, nextCursor: null } };
beforeEach(() => api.mockReset());
async function credentials(keyboard) {
  await keyboard.type(
    screen.getByLabelText('Email address'),
    'alice@example.test',
  );
  await keyboard.type(
    screen.getByLabelText('Password'),
    'Generated-demo-password42',
  );
}
describe('JWT account flow', () => {
  it('signs in, stores only the JWT and signs out', async () => {
    api
      .mockResolvedValueOnce({ token: 'valid-token', user })
      .mockResolvedValueOnce({ user })
      .mockResolvedValueOnce(empty);
    render(<App />);
    const keyboard = userEvent.setup();
    await credentials(keyboard);
    await keyboard.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('A fresh start for the community.');
    expect(localStorage.getItem(SESSION_KEY)).toBe('valid-token');
    expect(localStorage.length).toBe(1);
    expect(api.mock.calls[0][0]).toBe('/auth/login');
    await keyboard.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });
  it('registers with full name and persists the token', async () => {
    api
      .mockResolvedValueOnce({ token: 'register-token', user })
      .mockResolvedValueOnce({ user })
      .mockResolvedValueOnce(empty);
    render(<App />);
    const keyboard = userEvent.setup();
    await keyboard.click(
      screen.getByRole('button', { name: 'Create an account' }),
    );
    await keyboard.type(screen.getByLabelText('Full name'), 'Alice Demo');
    await credentials(keyboard);
    await keyboard.click(
      screen.getByRole('button', { name: 'Create account' }),
    );
    await screen.findByText('A fresh start for the community.');
    expect(api).toHaveBeenCalledWith(
      '/auth/register',
      expect.objectContaining({
        body: {
          name: 'Alice Demo',
          email: 'alice@example.test',
          password: 'Generated-demo-password42',
        },
      }),
    );
  });
  it('shows login failures without storing credentials', async () => {
    api.mockRejectedValueOnce(new Error('Email or password is incorrect.'));
    render(<App />);
    const keyboard = userEvent.setup();
    await credentials(keyboard);
    await keyboard.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Email or password is incorrect.');
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });
  it('restores the saved session and synchronizes sign-out from another tab', async () => {
    localStorage.setItem(SESSION_KEY, 'saved-token');
    api.mockResolvedValueOnce({ user }).mockResolvedValueOnce(empty);
    render(<App />);
    await screen.findByText('A fresh start for the community.');
    expect(api.mock.calls[0][1].token).toBe('saved-token');
    await act(async () => {
      localStorage.removeItem(SESSION_KEY);
      window.dispatchEvent(
        new StorageEvent('storage', { key: SESSION_KEY, newValue: null }),
      );
    });
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText('Alice Demo')).not.toBeInTheDocument();
  });
  it('removes expired tokens and asks for sign-in', async () => {
    localStorage.setItem(SESSION_KEY, 'expired-token');
    api.mockRejectedValueOnce(
      Object.assign(new Error('Expired'), { status: 401 }),
    );
    render(<App />);
    await screen.findByText('Your session expired. Please sign in again.');
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });
  it('keeps a token during network outage and retries verification', async () => {
    localStorage.setItem(SESSION_KEY, 'saved-token');
    api
      .mockRejectedValueOnce(new Error('Cannot reach API'))
      .mockResolvedValueOnce({ user })
      .mockResolvedValueOnce(empty);
    render(<App />);
    await screen.findByText('Cannot reach API');
    expect(localStorage.getItem(SESSION_KEY)).toBe('saved-token');
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry connection' }),
    );
    await screen.findByText('A fresh start for the community.');
  });
  it('explains unavailable browser storage rather than silently signing in', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Blocked');
    });
    api.mockResolvedValueOnce({ token: 'valid-token', user });
    render(<App />);
    const keyboard = userEvent.setup();
    await credentials(keyboard);
    await keyboard.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Browser storage is unavailable.',
    );
    expect(
      screen.queryByRole('button', { name: 'Sign out' }),
    ).not.toBeInTheDocument();
  });
});

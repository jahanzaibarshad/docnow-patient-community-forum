import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
export const observers = [];
class Observer {
  constructor(callback) {
    this.callback = callback;
    this.disconnected = false;
    observers.push(this);
  }
  observe = vi.fn();
  disconnect = vi.fn(() => {
    this.disconnected = true;
  });
  trigger() {
    this.callback([{ isIntersecting: true }]);
  }
}
beforeEach(() => {
  localStorage.clear();
  observers.length = 0;
  vi.stubGlobal('IntersectionObserver', Observer);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

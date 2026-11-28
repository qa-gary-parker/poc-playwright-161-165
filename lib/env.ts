import { test as base } from '@playwright/test';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function client(port: number) {
  const call = async (path: string, params: Record<string, string> = {}) =>
    (await fetch(`http://127.0.0.1:${port}${path}?${new URLSearchParams(params)}`)).json();
  return {
    enter: () => call('/enter'),
    leave: () => call('/leave'),
    inflight: async (): Promise<number> => (await call('/inflight')).inflight,
    setSettings: (value: string) => call('/settings', { value }),
    getSettings: async (): Promise<string> => (await call('/settings')).value,
    setRecord: (key: string, value: string) => call('/record', { key, value }),
    getRecord: async (key: string): Promise<string | null> => (await call('/record', { key })).value,
    deleteRecord: (key: string) => call('/delete', { key }),
  };
}

// Every test reports itself in flight for as long as its body runs
export function tracked(port: number) {
  const env = client(port);
  const test = base.extend<{ inFlight: void }>({
    inFlight: [async ({}, use) => {
      await env.enter();
      await use();
      await env.leave();
    }, { auto: true }],
  });
  return { test, env };
}

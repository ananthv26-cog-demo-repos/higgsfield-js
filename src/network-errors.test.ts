import http from 'http';
import { AddressInfo } from 'net';
import util from 'util';

import { HiggsfieldClient } from './client';
import { NetworkError } from './errors';
import { retryWithBackoff } from './utils/retry';
import { createHiggsfieldClient, reset } from './v2/client';

const API_KEY = 'test-api-key-0f3a9c';
const API_SECRET = 'test-api-secret-7d21be';
const WEBHOOK_SECRET = 'test-webhook-secret-5e8c44';
const SECRETS = [API_KEY, API_SECRET, WEBHOOK_SECRET];

let server: http.Server;
let slowURL: string;
let closedURL: string;

beforeAll(async () => {
  server = http.createServer(() => {
    // Never respond, so requests time out.
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  slowURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const closed = http.createServer();
  await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
  closedURL = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
  await new Promise<void>((resolve) => closed.close(() => resolve()));
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => reset());
afterEach(() => reset());

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected request to fail');
}

function expectNoSecrets(error: unknown, code: string) {
  expect(error).toBeInstanceOf(NetworkError);
  expect((error as NetworkError).code).toBe(code);
  const inspected = util.inspect(error, { depth: null });
  const serialized = JSON.stringify(error);
  for (const secret of SECRETS) {
    expect(inspected).not.toContain(secret);
    expect(serialized).not.toContain(secret);
  }
  expect(error).not.toHaveProperty('config');
  expect(error).not.toHaveProperty('request');
}

const common = { timeout: 200, maxRetries: 0 };
const webhook = { url: 'https://example.com/hook', secret: WEBHOOK_SECRET };

describe('requests that fail without a response do not leak credentials', () => {
  test('v1 client timeout', async () => {
    const client = new HiggsfieldClient({ ...common, apiKey: API_KEY, apiSecret: API_SECRET, baseURL: slowURL });
    const error = await captureError(
      client.generate('/v1/text2image/soul', { prompt: 'x' } as any, { webhook, withPolling: false })
    );
    expectNoSecrets(error, 'ECONNABORTED');
  });

  test('v1 client refused connection', async () => {
    const client = new HiggsfieldClient({ ...common, apiKey: API_KEY, apiSecret: API_SECRET, baseURL: closedURL });
    const error = await captureError(
      client.generate('/v1/text2image/soul', { prompt: 'x' } as any, { webhook, withPolling: false })
    );
    expectNoSecrets(error, 'ECONNREFUSED');
  });

  test('v2 client timeout', async () => {
    const client = createHiggsfieldClient({ ...common, credentials: `${API_KEY}:${API_SECRET}`, baseURL: slowURL });
    const error = await captureError(
      client.subscribe('flux-pro/kontext/max/text-to-image', { input: { prompt: 'x' }, webhook, withPolling: false })
    );
    expectNoSecrets(error, 'ECONNABORTED');
  });

  test('agent client timeout', async () => {
    const client = createHiggsfieldClient({ ...common, credentials: `${API_KEY}:${API_SECRET}`, agentBaseURL: slowURL });
    const error = await captureError(client.agents.sessions.create());
    expectNoSecrets(error, 'ECONNABORTED');
  });
});

describe('retryWithBackoff with NetworkError', () => {
  const retryConfig = { maxRetries: 2, backoff: 1, maxBackoff: 1 };

  test('retries retryable network codes', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(new NetworkError('socket hang up', 'ECONNRESET'))
      .mockResolvedValueOnce('ok');
    await expect(retryWithBackoff(fn, retryConfig)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  test('does not retry non-retryable network codes', async () => {
    const error = new NetworkError('timeout of 200ms exceeded', 'ECONNABORTED');
    const fn = jest.fn().mockRejectedValue(error);
    await expect(retryWithBackoff(fn, retryConfig)).rejects.toBe(error);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

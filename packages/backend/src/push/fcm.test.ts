import axios from 'axios';
import { generateKeyPairSync } from 'crypto';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { encrypt } from '../utils/crypto.js';
import { buildAssertionClaims, classifyFcmError, FcmSender } from './fcm.js';

describe('buildAssertionClaims', () => {
  it('has the FCM scope, Google token audience and a 1 h lifetime', () => {
    expect(
      buildAssertionClaims({ projectId: 'p', clientEmail: 'sa@x.com', privateKey: 'k' }, 1000),
    ).toEqual({
      iss: 'sa@x.com',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1000,
      exp: 4600,
    });
  });
});

describe('classifyFcmError', () => {
  it('maps UNREGISTERED to invalid-token', () => {
    const body = { error: { details: [{ errorCode: 'UNREGISTERED' }] } };
    expect(classifyFcmError(404, body)).toBe('invalid-token');
  });

  it('maps INVALID_ARGUMENT on the registration token to invalid-token', () => {
    const body = {
      error: {
        message: 'The registration token is not a valid FCM registration token',
        details: [{ errorCode: 'INVALID_ARGUMENT' }],
      },
    };
    expect(classifyFcmError(400, body)).toBe('invalid-token');
  });

  it('keeps other INVALID_ARGUMENT errors as error', () => {
    const body = { error: { message: 'Invalid JSON payload', details: [{ errorCode: 'INVALID_ARGUMENT' }] } };
    expect(classifyFcmError(400, body)).toBe('error');
  });

  it('maps 403 SENDER_ID_MISMATCH to invalid-token', () => {
    const body = { error: { details: [{ errorCode: 'SENDER_ID_MISMATCH' }] } };
    expect(classifyFcmError(403, body)).toBe('invalid-token');
    expect(classifyFcmError(403, { error: { details: [{ errorCode: 'PERMISSION_DENIED' }] } })).toBe('error');
  });

  it('maps a 500 to error', () => {
    expect(classifyFcmError(500, { error: {} })).toBe('error');
    expect(classifyFcmError(500, undefined)).toBe('error');
  });
});

describe('FcmSender', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const serviceAccount = JSON.stringify({
    type: 'service_account',
    project_id: 'my-proj',
    client_email: 'sa@my-proj.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  const goodRow = () => ({ id: 1, enabled: true, serviceAccountJson: encrypt(serviceAccount) });
  const message = { message: { token: 'device-token-123456', data: { v: '1' } } };

  function sender(findFirst: (...args: unknown[]) => Promise<unknown>) {
    const spy = vi.fn(findFirst);
    const prisma = { pushSettings: { findFirst: spy } } as unknown as PrismaClient;
    return { fcm: new FcmSender(prisma), findFirst: spy };
  }

  let post: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    post = vi.spyOn(axios, 'post').mockRejectedValue(new Error('unexpected network call'));
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not cache a database error', async () => {
    const { fcm, findFirst } = sender(async () => goodRow());
    findFirst.mockRejectedValueOnce(new Error('db down'));
    expect(await fcm.isReady()).toBe(false);
    expect(await fcm.isReady()).toBe(true);
    expect(await fcm.isReady()).toBe(true);
    expect(findFirst).toHaveBeenCalledTimes(2);
    expect(error.mock.calls[0][0]).toContain('[Push]');
  });

  it('caches a stored key that cannot be decrypted', async () => {
    const { fcm, findFirst } = sender(async () => ({ id: 1, enabled: true, serviceAccountJson: 'enc:bad:format' }));
    expect(await fcm.isReady()).toBe(false);
    expect(await fcm.isReady()).toBe(false);
    expect(findFirst).toHaveBeenCalledTimes(1);
  });

  it('ignores a load that was in flight when reset() ran', async () => {
    let release!: (row: unknown) => void;
    const { fcm, findFirst } = sender(async () => goodRow());
    findFirst.mockImplementationOnce(() => new Promise((r) => (release = r)));
    const ready = fcm.isReady();
    fcm.reset();
    release({ id: 1, enabled: false, serviceAccountJson: null });
    expect(await ready).toBe(true);
    expect(findFirst).toHaveBeenCalledTimes(2);
  });

  it('sends with an OAuth access token', async () => {
    const { fcm } = sender(async () => goodRow());
    post.mockResolvedValueOnce({ data: { access_token: 'access', expires_in: 3600 } });
    post.mockResolvedValueOnce({ data: {} });
    expect(await fcm.send(message)).toBe('ok');
    expect(post.mock.calls[0][0]).toBe('https://oauth2.googleapis.com/token');
    expect(post.mock.calls[1][0]).toBe('https://fcm.googleapis.com/v1/projects/my-proj/messages:send');
  });

  it('reports a failed token exchange as an OAuth failure, not a send failure', async () => {
    const { fcm } = sender(async () => goodRow());
    post.mockRejectedValue(Object.assign(new Error('Request failed'), { response: { status: 400 } }));
    expect(await fcm.sendDetailed(message)).toBe('auth-error');
    expect(await fcm.send(message)).toBe('error');
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls.every((c) => c[0] === 'https://oauth2.googleapis.com/token')).toBe(true);
    const logs = error.mock.calls.map((c) => String(c[0]));
    expect(logs).toEqual(['[Push] OAuth token exchange failed: HTTP 400', '[Push] OAuth token exchange failed: HTTP 400']);
  });
});

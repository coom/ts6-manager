import { describe, it, expect } from 'vitest';
import { buildAssertionClaims, classifyFcmError } from './fcm.js';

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

  it('maps a 500 to error', () => {
    expect(classifyFcmError(500, { error: {} })).toBe('error');
    expect(classifyFcmError(500, undefined)).toBe('error');
  });
});

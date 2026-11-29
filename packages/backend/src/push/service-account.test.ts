import { describe, it, expect } from 'vitest';
import { parseServiceAccount } from './service-account.js';

const valid = {
  type: 'service_account',
  project_id: 'my-proj',
  client_email: 'sa@my-proj.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
};

function status(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (e) {
    return (e as { statusCode?: number }).statusCode;
  }
  return undefined;
}

describe('parseServiceAccount', () => {
  it('accepts a valid key', () => {
    expect(parseServiceAccount(JSON.stringify(valid))).toEqual({
      projectId: 'my-proj',
      clientEmail: valid.client_email,
      privateKey: valid.private_key,
    });
  });

  it('rejects bad JSON, wrong type, missing private_key', () => {
    expect(status(() => parseServiceAccount('{nope'))).toBe(400);
    expect(status(() => parseServiceAccount(JSON.stringify({ ...valid, type: 'authorized_user' })))).toBe(400);
    const { private_key: _omit, ...noKey } = valid;
    expect(status(() => parseServiceAccount(JSON.stringify(noKey)))).toBe(400);
    expect(status(() => parseServiceAccount('null'))).toBe(400);
  });
});

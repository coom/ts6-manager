import axios from 'axios';
import jwt from 'jsonwebtoken';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { decrypt } from '../utils/crypto.js';
import { parseServiceAccount, type ServiceAccount } from './service-account.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

export type SendResult = 'ok' | 'invalid-token' | 'error';

export function buildAssertionClaims(sa: ServiceAccount, nowSec: number): Record<string, unknown> {
  return {
    iss: sa.clientEmail,
    scope: FCM_SCOPE,
    aud: TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  };
}

export function classifyFcmError(status: number, body: any): SendResult {
  const error = body?.error;
  const details: any[] = Array.isArray(error?.details) ? error.details : [];
  const hasCode = (code: string) => details.some((d) => d?.errorCode === code);
  if (status === 404 && hasCode('UNREGISTERED')) return 'invalid-token';
  // Token registered with another Firebase project: never deliverable here.
  if (status === 403 && hasCode('SENDER_ID_MISMATCH')) return 'invalid-token';
  if (
    status === 400 &&
    hasCode('INVALID_ARGUMENT') &&
    /registration token/i.test(String(error?.message ?? ''))
  ) {
    return 'invalid-token';
  }
  return 'error';
}

function tail(token: unknown): string {
  return typeof token === 'string' ? `...${token.slice(-6)}` : '?';
}

/** `send` result plus the token exchange failure, which concerns every
 *  device of a dispatch and not only the one being sent to. */
export type SendOutcome = SendResult | 'auth-error';

export class FcmSender {
  private loaded = false;
  private account: ServiceAccount | null = null;
  private accessToken: { value: string; expiresAtMs: number } | null = null;
  /** Bumped by reset(): a load or token fetch started before it is stale. */
  private generation = 0;

  constructor(private prisma: PrismaClient) {}

  /** Drop cached settings and access token (after settings change). */
  reset(): void {
    this.generation++;
    this.loaded = false;
    this.account = null;
    this.accessToken = null;
  }

  async isReady(): Promise<boolean> {
    return (await this.load()) !== null;
  }

  async send(message: Record<string, unknown>): Promise<SendResult> {
    const outcome = await this.sendDetailed(message);
    return outcome === 'auth-error' ? 'error' : outcome;
  }

  /** Like send, but reports a failed OAuth token exchange as 'auth-error'. */
  async sendDetailed(message: Record<string, unknown>): Promise<SendOutcome> {
    const sa = await this.load();
    if (!sa) return 'error';
    const accessToken = await this.getAccessToken(sa);
    if (accessToken === null) return 'auth-error';
    const tokenTail = tail((message as any)?.message?.token);
    try {
      await axios.post(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.projectId)}/messages:send`,
        message,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: 10000,
          maxRedirects: 0,
        },
      );
      return 'ok';
    } catch (err: any) {
      const status = err?.response?.status;
      if (typeof status === 'number') {
        const result = classifyFcmError(status, err.response?.data);
        if (result === 'invalid-token') return result;
        if (status === 401) this.accessToken = null;
        console.error(`[Push] FCM send failed for ${tokenTail}: HTTP ${status}`);
      } else {
        console.error(`[Push] FCM send failed for ${tokenTail}: ${err?.code ?? 'network error'}`);
      }
      return 'error';
    }
  }

  /** Cached service account. A database error is not cached (the next call
   *  retries); an unusable stored key is, until reset(). */
  private async load(): Promise<ServiceAccount | null> {
    if (this.loaded) return this.account;
    const generation = this.generation;
    const row = await this.prisma.pushSettings.findFirst().catch((err: any) => {
      console.error(`[Push] Cannot read push settings: ${err?.message ?? 'unknown error'}`);
      return undefined;
    });
    if (row === undefined) return null;
    // Settings changed while reading: read them again.
    if (generation !== this.generation) return this.load();
    let account: ServiceAccount | null = null;
    if (row && row.enabled && row.serviceAccountJson) {
      try {
        account = parseServiceAccount(decrypt(row.serviceAccountJson));
      } catch (err: any) {
        console.error(`[Push] Cannot load service account: ${err?.message ?? 'unknown error'}`);
      }
    }
    this.account = account;
    this.loaded = true;
    return account;
  }

  /** OAuth access token, or null when the exchange failed (already logged). */
  private async getAccessToken(sa: ServiceAccount): Promise<string | null> {
    const now = Date.now();
    if (this.accessToken && now < this.accessToken.expiresAtMs) return this.accessToken.value;
    const generation = this.generation;
    try {
      const assertion = jwt.sign(buildAssertionClaims(sa, Math.floor(now / 1000)), sa.privateKey, {
        algorithm: 'RS256',
      });
      const res = await axios.post(
        TOKEN_URL,
        new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: 10000,
          maxRedirects: 0,
        },
      );
      const value = res.data?.access_token;
      if (typeof value !== 'string' || !value) throw new Error('no access_token in response');
      const expiresIn = Number(res.data?.expires_in) || 3600;
      // A token fetched for settings dropped by reset() is not kept.
      if (generation === this.generation) {
        this.accessToken = { value, expiresAtMs: now + Math.max(0, expiresIn - 60) * 1000 };
      }
      return value;
    } catch (err: any) {
      const status = err?.response?.status;
      const reason = typeof status === 'number' ? `HTTP ${status}` : (err?.message ?? 'unknown error');
      console.error(`[Push] OAuth token exchange failed: ${reason}`);
      return null;
    }
  }
}

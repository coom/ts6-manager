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

export class FcmSender {
  private loaded = false;
  private account: ServiceAccount | null = null;
  private accessToken: { value: string; expiresAtMs: number } | null = null;

  constructor(private prisma: PrismaClient) {}

  /** Drop cached settings and access token (after settings change). */
  reset(): void {
    this.loaded = false;
    this.account = null;
    this.accessToken = null;
  }

  async isReady(): Promise<boolean> {
    return (await this.load()) !== null;
  }

  async send(message: Record<string, unknown>): Promise<SendResult> {
    const sa = await this.load();
    if (!sa) return 'error';
    const tokenTail = tail((message as any)?.message?.token);
    try {
      const accessToken = await this.getAccessToken(sa);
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

  private async load(): Promise<ServiceAccount | null> {
    if (this.loaded) return this.account;
    try {
      const row = await this.prisma.pushSettings.findFirst();
      if (!row || !row.enabled || !row.serviceAccountJson) {
        this.account = null;
      } else {
        this.account = parseServiceAccount(decrypt(row.serviceAccountJson));
      }
    } catch (err: any) {
      console.error(`[Push] Cannot load service account: ${err?.message ?? 'unknown error'}`);
      this.account = null;
    }
    this.loaded = true;
    return this.account;
  }

  private async getAccessToken(sa: ServiceAccount): Promise<string> {
    const now = Date.now();
    if (this.accessToken && now < this.accessToken.expiresAtMs) return this.accessToken.value;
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
    const value = res.data?.access_token as string;
    if (!value) throw new Error('no access_token in response');
    const expiresIn = Number(res.data?.expires_in) || 3600;
    this.accessToken = { value, expiresAtMs: now + Math.max(0, expiresIn - 60) * 1000 };
    return value;
  }
}

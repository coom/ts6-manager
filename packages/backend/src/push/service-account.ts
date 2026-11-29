import { createPrivateKey } from 'crypto';
import { AppError } from '../middleware/error-handler.js';

export interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

function nonEmpty(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/** Parse a Firebase service account JSON file. Never echoes the content in errors. */
export function parseServiceAccount(raw: string): ServiceAccount {
  let json: any;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new AppError(400, 'Invalid service account JSON');
  }
  if (
    !json ||
    typeof json !== 'object' ||
    json.type !== 'service_account' ||
    !nonEmpty(json.project_id) ||
    !nonEmpty(json.client_email) ||
    !nonEmpty(json.private_key)
  ) {
    throw new AppError(400, 'Invalid service account JSON');
  }
  try {
    createPrivateKey(json.private_key);
  } catch {
    throw new AppError(400, 'Invalid service account JSON');
  }
  return { projectId: json.project_id, clientEmail: json.client_email, privateKey: json.private_key };
}

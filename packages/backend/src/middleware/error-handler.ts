import { Request, Response, NextFunction } from 'express';
import multer from 'multer';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public details?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class TSApiError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
    this.name = 'TSApiError';
  }
}

// Errors raised by busboy 1.6.0 (used by multer 2.x) for a malformed multipart
// request. They are plain Error instances, not MulterError, so they are
// recognised by their exact message:
// - lib/index.js:9 'Malformed content type', :36 'Unsupported content type: ...',
//   :53 'Missing Content-Type' (constructor, header parsing)
// - lib/types/multipart.js:233 'Multipart: Boundary not found' (constructor)
// - lib/types/multipart.js:398 and :605 'Malformed part header' (parser)
// - lib/types/multipart.js:588 and :612 'Unexpected end of form' (truncated body)
// - lib/types/multipart.js:609 'Unexpected end of file' (truncated file part)
const MALFORMED_MULTIPART_MESSAGES = new Set([
  'Malformed content type',
  'Missing Content-Type',
  'Multipart: Boundary not found',
  'Malformed part header',
  'Unexpected end of form',
  'Unexpected end of file',
]);
const UNSUPPORTED_CONTENT_TYPE = /^Unsupported content type: /;

export function isMalformedMultipartError(err: Error): boolean {
  return MALFORMED_MULTIPART_MESSAGES.has(err.message) || UNSUPPORTED_CONTENT_TYPE.test(err.message);
}

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction) {
  console.error(`[Error] ${err.name}: ${err.message}`);

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      details: err.details,
    });
    return;
  }

  if (err instanceof TSApiError) {
    res.status(502).json({
      error: 'TeamSpeak API Error',
      code: err.code,
      details: err.message,
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.message });
    return;
  }

  if (isMalformedMultipartError(err)) {
    res.status(400).json({ error: err.message });
    return;
  }

  res.status(500).json({ error: 'Internal server error' });
}

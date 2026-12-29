import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import createError from 'http-errors';
import type { Request, Response } from 'express';

const GENERIC = 'Something went wrong on our side. Please try again in a moment.';
const PRISMA =
  '\nInvalid `prismaConfig_1.default.report.create()` invocation in\n/app/dist/services/report.service.js:119:47\n\nPrisma needs to perform transactions, which requires your MongoDB server to be run as a replica set.';

async function respond(err: unknown, nodeEnv: string) {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', nodeEnv);
  const log = vi.fn();
  vi.doMock('../../configs/loggerConfig', () => ({ globalLog: { error: log } }));
  const { default: handler } = await import('../../middlewares/errorHandler');
  const out: { status?: number; body?: Record<string, unknown> } = {};
  const res = {
    status(code: number) { out.status = code; return res; },
    send(body: Record<string, unknown>) { out.body = body; return res; },
  };
  handler(err as never, {} as Request, res as unknown as Response, vi.fn());
  return { ...out, log };
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock('../../configs/loggerConfig');
});

describe('global error handler', () => {
  it.each(['prod', 'dev'])('hides database errors from users in %s but logs them', async (env) => {
    const { status, body, log } = await respond(new Error(PRISMA), env);
    expect(status).toBe(500);
    expect(body?.message).toBe(GENERIC);
    expect(log.mock.calls[0][1].message).toBe(PRISMA);
  });

  it('sends nothing but the status and message in prod', async () => {
    const { body } = await respond(new Error(PRISMA), 'prod');
    expect(body).toEqual({ status: 'error', message: GENERIC });
  });

  it('hides internal 500s raised in code', async () => {
    const { body } = await respond(createError(500, 'requireStore did not run'), 'prod');
    expect(body?.message).toBe(GENERIC);
  });

  it.each([
    [404, 'Listing not found'],
    [409, 'You have already reported this'],
    [502, 'Could not send the setup email. Please try again.'],
    [503, 'Exchange rates are unavailable right now'],
  ])('keeps the written message for %i', async (code, message) => {
    const { status, body } = await respond(createError(code, message), 'prod');
    expect(status).toBe(code);
    expect(body?.message).toBe(message);
  });
});

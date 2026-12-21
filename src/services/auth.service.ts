import createError from 'http-errors';
import bcrypt from 'bcryptjs';
import prisma from '../configs/prismaConfig';
import { globalLog } from '../configs/loggerConfig';
import type { JwtPayload } from '../types/express';
import {
  generateToken,
  hashToken,
  expiresIn,
  SETUP_TOKEN_TTL_MS,
  RESET_TOKEN_TTL_MS,
  SESSION_TTL_MS,
} from '../utils/adminAuthTokens';
import { sendAdminPasswordResetEmail, sendAdminPasswordSetupEmail } from './email.service';

const BCRYPT_COST = 12;

const DUMMY_HASH = bcrypt.hashSync('password-that-is-never-valid', BCRYPT_COST);

const MAX_TOKENS_PER_HOUR = 3;

type AdminProfile = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'CUSTOMER' | 'ADMIN';
  passwordHash: string | null;
};

const PROFILE_SELECT = {
  userId: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  passwordHash: true,
} as const;

function toSessionUser(profile: AdminProfile): JwtPayload {
  return {
    id: profile.userId,
    email: profile.email,
    firstName: profile.firstName,
    lastName: profile.lastName,
    role: profile.role,
  };
}

export type AdminLoginResult =
  | { outcome: 'SESSION'; rawToken: string; expiresAt: Date; user: JwtPayload }
  | { outcome: 'SETUP_REQUIRED' };

export async function adminLogin(email: string, password: string): Promise<AdminLoginResult> {
  const profile = (await prisma.userProfile.findUnique({
    where: { email },
    select: PROFILE_SELECT,
  })) as AdminProfile | null;

  if (!profile || profile.role !== 'ADMIN') {
    await bcrypt.compare(password, DUMMY_HASH);
    throw createError(401, 'Invalid email or password');
  }

  if (!profile.passwordHash) {
    if (!(await overTokenLimit(profile.userId))) {
      await issueSetupToken(profile.userId, profile.email, profile.firstName).catch((err: unknown) => {
        globalLog.error('Failed to send setup email on login', { message: (err as Error)?.message });
      });
    }
    return { outcome: 'SETUP_REQUIRED' };
  }

  const ok = await bcrypt.compare(password, profile.passwordHash);
  if (!ok) throw createError(401, 'Invalid email or password');

  await prisma.adminSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });

  const { raw, hash } = generateToken();
  const expiresAt = expiresIn(SESSION_TTL_MS);

  await prisma.adminSession.create({
    data: { userId: profile.userId, tokenHash: hash, expiresAt, revokedAt: null },
  });

  return { outcome: 'SESSION', rawToken: raw, expiresAt, user: toSessionUser(profile) };
}

export async function getSessionUser(rawToken: string): Promise<JwtPayload | null> {
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    select: { userId: true, expiresAt: true, revokedAt: true },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;

  const profile = (await prisma.userProfile.findUnique({
    where: { userId: session.userId },
    select: PROFILE_SELECT,
  })) as AdminProfile | null;

  if (!profile || profile.role !== 'ADMIN') return null;

  return toSessionUser(profile);
}

export async function logout(rawToken: string): Promise<void> {
  await prisma.adminSession.updateMany({
    where: { tokenHash: hashToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

async function supersedeTokens(userId: string, purpose: 'SETUP' | 'RESET'): Promise<void> {
  await prisma.adminAuthToken.updateMany({
    where: { userId, purpose, usedAt: null },
    data: { usedAt: new Date() },
  });
}

async function overTokenLimit(userId: string): Promise<boolean> {
  const recent = await prisma.adminAuthToken.count({
    where: { userId, createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  return recent >= MAX_TOKENS_PER_HOUR;
}

export async function issueSetupToken(
  userId: string,
  email: string,
  firstName: string,
): Promise<Date> {
  await supersedeTokens(userId, 'SETUP');

  const { raw, hash } = generateToken();
  const expiresAt = expiresIn(SETUP_TOKEN_TTL_MS);

  await prisma.adminAuthToken.create({
    data: { userId, tokenHash: hash, purpose: 'SETUP', expiresAt, usedAt: null },
  });

  await sendAdminPasswordSetupEmail({ to: email, firstName, token: raw });

  return expiresAt;
}

export async function forgotPassword(email: string): Promise<void> {
  const profile = (await prisma.userProfile.findUnique({
    where: { email },
    select: PROFILE_SELECT,
  })) as AdminProfile | null;

  if (!profile || profile.role !== 'ADMIN') return;
  if (await overTokenLimit(profile.userId)) return;

  if (!profile.passwordHash) {
    await issueSetupToken(profile.userId, profile.email, profile.firstName);
    return;
  }

  await supersedeTokens(profile.userId, 'RESET');

  const { raw, hash } = generateToken();
  await prisma.adminAuthToken.create({
    data: {
      userId: profile.userId,
      tokenHash: hash,
      purpose: 'RESET',
      expiresAt: expiresIn(RESET_TOKEN_TTL_MS),
      usedAt: null,
    },
  });

  await sendAdminPasswordResetEmail({
    to: profile.email,
    firstName: profile.firstName,
    token: raw,
  });
}

async function consumeToken(
  rawToken: string,
  purpose: 'SETUP' | 'RESET',
  invalidMessage: string,
): Promise<string> {
  const tokenHash = hashToken(rawToken);

  const claimed = await prisma.adminAuthToken.updateMany({
    where: { tokenHash, purpose, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });

  if (claimed.count !== 1) throw createError(400, invalidMessage);

  const token = await prisma.adminAuthToken.findUnique({
    where: { tokenHash },
    select: { userId: true },
  });

  if (!token) throw createError(400, invalidMessage);
  return token.userId;
}

async function applyNewPassword(userId: string, password: string, invalidMessage: string): Promise<void> {
  const profile = await prisma.userProfile.findUnique({
    where: { userId },
    select: { role: true },
  });

  if (!profile || profile.role !== 'ADMIN') throw createError(400, invalidMessage);

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

  await prisma.userProfile.update({
    where: { userId },
    data: { passwordHash, passwordSetAt: new Date() },
  });

  await revokeAdminAccess(userId);
}

export async function setupPassword(rawToken: string, password: string): Promise<void> {
  const message = 'This setup link is invalid, expired, or has already been used.';
  const userId = await consumeToken(rawToken, 'SETUP', message);
  await applyNewPassword(userId, password, message);
}

export async function resetPassword(rawToken: string, password: string): Promise<void> {
  const message = 'This reset link is invalid, expired, or has already been used.';
  const userId = await consumeToken(rawToken, 'RESET', message);
  await applyNewPassword(userId, password, message);
}

export async function revokeAdminAccess(userId: string): Promise<void> {
  const now = new Date();

  await Promise.all([
    prisma.adminSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.adminAuthToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: now },
    }),
  ]);
}

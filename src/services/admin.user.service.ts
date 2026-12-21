import createError from 'http-errors';
import prisma from '../configs/prismaConfig';
import { buildPagination } from '../utils/pagination';
import { globalLog } from '../configs/loggerConfig';
import { issueSetupToken, revokeAdminAccess } from './auth.service';
import type { AdminUserListInput, AdminUserRoleInput } from '../validators/admin.user.validator';

function seededAdminEmails(): string[] {
  return (process.env.SEEDED_ADMIN_EMAILS || process.env.SEED_ADMIN_EMAIL || process.env.ADMIN_EMAIL || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export async function assertCanManageAdmins(adminUserId: string) {
  const admin = await prisma.userProfile.findUnique({
    where: { userId: adminUserId },
    select: { role: true, email: true },
  });

  if (!admin || admin.role !== 'ADMIN') {
    throw createError(403, 'Admin access required');
  }

  const allowedEmails = seededAdminEmails();
  if (allowedEmails.length > 0 && !allowedEmails.includes(admin.email.toLowerCase())) {
    throw createError(403, 'Only the seeded admin can promote users');
  }
}

export type AdminInviteStatus = 'ACTIVE' | 'AWAITING_SETUP' | 'INVITE_EXPIRED';

const USER_SELECT = {
  id: true,
  userId: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  createdAt: true,
  passwordHash: true,
} as const;

type UserRow = {
  id: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  createdAt: Date;
  passwordHash: string | null;
};

type VendorStore = { name: string; status: string };

function toAdminUserDto(user: UserRow, inviteExpiresAt: Date | null, store: VendorStore | null = null) {
  const adminStatus: AdminInviteStatus | null =
    user.role !== 'ADMIN'
      ? null
      : user.passwordHash
        ? 'ACTIVE'
        : inviteExpiresAt
          ? 'AWAITING_SETUP'
          : 'INVITE_EXPIRED';

  return {
    id: user.id,
    userId: user.userId,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    createdAt: user.createdAt,
    adminStatus,
    isVendor: store !== null,
    storeName: store?.name ?? null,
    vendorStatus: store?.status ?? null,
    inviteExpiresAt: adminStatus === 'AWAITING_SETUP' ? inviteExpiresAt : null,
  };
}

async function vendorStores(users: UserRow[]): Promise<Map<string, VendorStore>> {
  if (users.length === 0) return new Map();
  const stores = await prisma.store.findMany({
    where: { ownerId: { in: users.map((u) => u.userId) }, kind: 'PERSONAL' },
    select: { ownerId: true, name: true, status: true },
  });
  return new Map(stores.map((s) => [s.ownerId, { name: s.name, status: s.status }]));
}

async function pendingInvites(users: UserRow[]): Promise<Map<string, Date>> {
  const waiting = users.filter((u) => u.role === 'ADMIN' && !u.passwordHash).map((u) => u.userId);
  if (waiting.length === 0) return new Map();

  const tokens = await prisma.adminAuthToken.findMany({
    where: {
      userId: { in: waiting },
      purpose: 'SETUP',
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { userId: true, expiresAt: true },
  });

  return new Map(tokens.map((t) => [t.userId, t.expiresAt]));
}

export async function listUsers(query: AdminUserListInput) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const skip = (page - 1) * limit;

  const where: Record<string, unknown> = {};
  if (query.role) where.role = query.role;
  if (query.vendor !== undefined) {
    const owners = await prisma.store.findMany({
      where: { kind: 'PERSONAL' },
      select: { ownerId: true },
      distinct: ['ownerId'],
    });
    const ids = owners.map((o) => o.ownerId);
    where.userId = query.vendor ? { in: ids } : { notIn: ids };
  }
  if (query.search) {
    where.OR = [
      { email: { contains: query.search, mode: 'insensitive' } },
      { firstName: { contains: query.search, mode: 'insensitive' } },
      { lastName: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const [users, total] = await Promise.all([
    prisma.userProfile.findMany({
      where,
      select: USER_SELECT,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.userProfile.count({ where }),
  ]);

  const [invites, stores] = await Promise.all([
    pendingInvites(users as UserRow[]),
    vendorStores(users as UserRow[]),
  ]);

  return {
    data: (users as UserRow[]).map((u) =>
      toAdminUserDto(u, invites.get(u.userId) ?? null, stores.get(u.userId) ?? null),
    ),
    pagination: buildPagination(total, page, limit),
  };
}

export async function updateUserRole(
  adminUserId: string,
  profileId: string,
  input: AdminUserRoleInput,
) {
  await assertCanManageAdmins(adminUserId);

  const target = await prisma.userProfile.findUnique({
    where: { id: profileId },
    select: {
      id: true,
      userId: true,
      role: true,
      email: true,
      firstName: true,
      passwordHash: true,
    },
  });

  if (!target) throw createError(404, 'User not found');
  if (target.userId === adminUserId && input.role !== 'ADMIN') {
    throw createError(400, 'You cannot remove your own admin role');
  }

  const updated = (await prisma.userProfile.update({
    where: { id: profileId },
    data: { role: input.role },
    select: USER_SELECT,
  })) as UserRow;

  const promoted = target.role !== 'ADMIN' && input.role === 'ADMIN';
  const demoted = target.role === 'ADMIN' && input.role !== 'ADMIN';

  if (promoted && !target.passwordHash) {
    try {
      const expiresAt = await issueSetupToken(target.userId, target.email, target.firstName);
      return { ...toAdminUserDto(updated, expiresAt), setupEmailSent: true };
    } catch (err) {
      globalLog.error('Failed to send admin setup email', {
        userId: target.userId,
        message: (err as Error)?.message,
      });
      return { ...toAdminUserDto(updated, null), setupEmailSent: false };
    }
  }

  if (demoted) await revokeAdminAccess(target.userId);

  return toAdminUserDto(updated, null);
}

export async function resendSetupLink(adminUserId: string, profileId: string) {
  await assertCanManageAdmins(adminUserId);

  const target = await prisma.userProfile.findUnique({
    where: { id: profileId },
    select: { userId: true, email: true, firstName: true, role: true, passwordHash: true },
  });

  if (!target) throw createError(404, 'User not found');
  if (target.role !== 'ADMIN') throw createError(400, 'This user is not an admin');

  if (target.passwordHash) throw createError(400, 'This admin has already set a password');

  try {
    const expiresAt = await issueSetupToken(target.userId, target.email, target.firstName);
    return { sent: true, expiresAt };
  } catch (err) {
    globalLog.error('Failed to resend admin setup email', {
      userId: target.userId,
      message: (err as Error)?.message,
    });
    throw createError(502, 'Could not send the setup email. Please try again.');
  }
}

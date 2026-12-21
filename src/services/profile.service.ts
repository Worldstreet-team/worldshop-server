import prisma from '../configs/prismaConfig';
import type { UpdateProfileInput } from '../validators/profile.validator';
import type { JwtPayload } from '../types/express';

export async function getOrCreateProfile(user: JwtPayload) {
  if (!user.id) {
    throw new Error('User ID is required to get or create a profile');
  }

  let profile = await prisma.userProfile.findUnique({
    where: { userId: user.id },
  });

  if (!profile) {
    if (user.email) {
      const existingByEmail = await prisma.userProfile.findUnique({
        where: { email: user.email },
      });

      if (existingByEmail) {
        profile = await prisma.userProfile.update({
          where: { email: user.email },
          data: {
            userId: user.id,
            firstName: existingByEmail.firstName || user.firstName || 'User',
            lastName: existingByEmail.lastName || user.lastName || '',
          },
        });
        return profile;
      }
    }

    profile = await prisma.userProfile.create({
      data: {
        userId: user.id,
        email: user.email || '',
        firstName: user.firstName || 'User',
        lastName: user.lastName || '',
      },
    });
  } else {
    const needsUpdate =
      (!profile.firstName && user.firstName) ||
      (!profile.lastName && user.lastName);

    if (needsUpdate) {
      profile = await prisma.userProfile.update({
        where: { userId: user.id },
        data: {
          firstName: profile.firstName || user.firstName || 'User',
          lastName: profile.lastName || user.lastName || '',
        },
      });
    }
  }

  return profile;
}

export async function updateProfile(userId: string, data: UpdateProfileInput) {
  const updateData: Record<string, unknown> = { ...data };
  if (data.dateOfBirth !== undefined) {
    updateData.dateOfBirth = data.dateOfBirth ? new Date(data.dateOfBirth) : null;
  }

  const profile = await prisma.userProfile.update({
    where: { userId },
    data: updateData,
  });

  return profile;
}

export async function getProfileByUserId(userId: string) {
  return prisma.userProfile.findUnique({
    where: { userId },
  });
}

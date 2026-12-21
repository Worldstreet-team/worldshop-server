import { Request, Response, NextFunction } from 'express';
import { getAuth, clerkClient } from '@clerk/express';
import prisma from '../configs/prismaConfig';

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const auth = getAuth(req);

    if (!auth?.userId) {
      res.status(401).json({
        success: false,
        message: 'Authentication required. Please log in.',
      });
      return;
    }

    const clerkUser = await clerkClient.users.getUser(auth.userId);

    const profile = await prisma.userProfile.findUnique({
      where: { userId: auth.userId },
      select: { role: true },
    });

    req.user = {
      id: auth.userId,
      email: clerkUser.emailAddresses?.[0]?.emailAddress || '',
      firstName: clerkUser.firstName || '',
      lastName: clerkUser.lastName || '',
      role: (profile?.role as 'CUSTOMER' | 'ADMIN') || 'CUSTOMER',
    };

    next();
  } catch (err) {
    res.status(401).json({
      success: false,
      message: 'Invalid session. Please log in again.',
    });
  }
}

export async function optionalAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const auth = getAuth(req);

    if (auth?.userId) {
      const clerkUser = await clerkClient.users.getUser(auth.userId);

      const profile = await prisma.userProfile.findUnique({
        where: { userId: auth.userId },
        select: { role: true },
      });

      req.user = {
        id: auth.userId,
        email: clerkUser.emailAddresses?.[0]?.emailAddress || '',
        firstName: clerkUser.firstName || '',
        lastName: clerkUser.lastName || '',
        role: (profile?.role as 'CUSTOMER' | 'ADMIN') || 'CUSTOMER',
      };
    }
  } catch {
    // Session invalid — proceed as guest
  }

  next();
}

import { Request, Response, NextFunction } from 'express';
import prisma from '../configs/prismaConfig';

export async function requireStore(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.user?.id) {
    res.status(401).json({ success: false, message: 'Authentication required.' });
    return;
  }

  const store = await prisma.store.findFirst({
    where: { ownerId: req.user.id, kind: 'PERSONAL' },
    select: { id: true, slug: true, status: true, country: true, state: true, city: true },
  });

  if (!store) {
    res.status(403).json({
      success: false,
      code: 'NO_STORE',
      message: 'Create a store before managing listings.',
    });
    return;
  }

  if (store.status === 'BANNED' || store.status === 'SUSPENDED') {
    res.status(403).json({
      success: false,
      code: store.status,
      message:
        store.status === 'BANNED'
          ? 'This store has been banned.'
          : 'This store is suspended. Contact support.',
    });
    return;
  }

  req.store = store;
  next();
}

export async function requireMall(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.user?.id) {
    res.status(401).json({ success: false, message: 'Authentication required.' });
    return;
  }

  const mall = await prisma.mall.findUnique({
    where: { ownerId: req.user.id },
    select: { id: true, slug: true, status: true, country: true, state: true, city: true },
  });

  if (!mall) {
    res.status(403).json({
      success: false,
      code: 'NO_MALL',
      message: 'Create a mall before managing stores.',
    });
    return;
  }

  if (mall.status === 'BANNED' || mall.status === 'SUSPENDED') {
    res.status(403).json({
      success: false,
      code: mall.status,
      message:
        mall.status === 'BANNED'
          ? 'This mall has been banned.'
          : 'This mall is suspended. Contact support.',
    });
    return;
  }

  req.mall = mall;
  next();
}

export async function requireSubstore(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!req.mall) {
    res.status(500).json({ success: false, message: 'requireSubstore used without requireMall.' });
    return;
  }

  const substoreId = String(req.params.substoreId);
  if (!/^[0-9a-f]{24}$/.test(substoreId)) {
    res.status(404).json({ success: false, message: 'Store not found.' });
    return;
  }

  const substore = await prisma.store.findFirst({
    where: { id: substoreId, mallId: req.mall.id, kind: 'MALL_SUBSTORE' },
    select: { id: true, slug: true, status: true, country: true, state: true, city: true },
  });

  if (!substore) {
    res.status(404).json({ success: false, message: 'Store not found.' });
    return;
  }

  if (substore.status === 'DRAFT') {
    res.status(409).json({
      success: false,
      code: 'SUBSTORE_ARCHIVED',
      message: 'This store is archived. Restore it before managing its listings.',
    });
    return;
  }

  req.store = substore;
  next();
}

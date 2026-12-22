import prisma from '../configs/prismaConfig';

export async function findStoreImageValues(storeId: string): Promise<unknown[]> {
  const [store, listings] = await Promise.all([
    prisma.store.findUnique({ where: { id: storeId }, select: { logo: true, banner: true } }),
    prisma.product.findMany({
      where: { storeId },
      select: { images: true, variants: { select: { images: true } } },
    }),
  ]);

  return [
    store?.logo,
    store?.banner,
    ...listings.flatMap((listing) => [listing.images, ...listing.variants.map((variant) => variant.images)]),
  ];
}

export async function findMallImageValues(mallId: string): Promise<unknown[]> {
  const [mall, substores] = await Promise.all([
    prisma.mall.findUnique({ where: { id: mallId }, select: { logo: true, banner: true } }),
    prisma.store.findMany({ where: { mallId }, select: { logo: true, banner: true } }),
  ]);

  return [mall?.logo, mall?.banner, ...substores.flatMap((substore) => [substore.logo, substore.banner])];
}

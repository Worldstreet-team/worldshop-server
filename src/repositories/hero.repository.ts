import prisma from '../configs/prismaConfig';
import type { Prisma } from '../../generated/prisma';

const IN_DISPLAY_ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

const PUBLIC_FIELDS = {
  id: true,
  title: true,
  eyebrow: true,
  body: true,
  actionLabel: true,
  actionHref: true,
  image: true,
  imageAlt: true,
  imageFocus: true,
} as const;

const isObjectId = (id: string): boolean => /^[a-f\d]{24}$/i.test(id);

export const findActive = () =>
  prisma.heroSlide.findMany({ where: { isActive: true }, orderBy: IN_DISPLAY_ORDER, select: PUBLIC_FIELDS });

export const findAll = () => prisma.heroSlide.findMany({ orderBy: IN_DISPLAY_ORDER });

export const findById = async (id: string) =>
  isObjectId(id) ? prisma.heroSlide.findUnique({ where: { id } }) : null;

export const findIds = async (): Promise<string[]> => {
  const slides = await prisma.heroSlide.findMany({ select: { id: true } });
  return slides.map((slide) => slide.id);
};

export const count = () => prisma.heroSlide.count();

export const findHighestSortOrder = async (): Promise<number | null> => {
  const last = await prisma.heroSlide.findFirst({ orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  return last ? last.sortOrder : null;
};

export const insert = (data: Prisma.HeroSlideCreateInput) => prisma.heroSlide.create({ data });

export const updateById = (id: string, data: Prisma.HeroSlideUpdateInput) =>
  prisma.heroSlide.update({ where: { id }, data });

export const deleteById = (id: string) => prisma.heroSlide.delete({ where: { id } });

export const saveOrder = (positions: { id: string; sortOrder: number }[]) =>
  prisma.$transaction(
    positions.map(({ id, sortOrder }) => prisma.heroSlide.update({ where: { id }, data: { sortOrder } })),
  );

import { z } from 'zod';

export const HERO_IMAGE_FOCUS = ['center', 'top', 'bottom', 'left', 'right'] as const;

const SITE_PATH = /^\/(?!\/)/;
const HTTPS_ADDRESS = /^https:\/\/[^\s/]+/i;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const isSafeLink = (value: string): boolean => SITE_PATH.test(value) || HTTPS_ADDRESS.test(value);
const title = z.string().trim().min(1, 'Add a title').max(80);
const actionLabel = z.string().trim().min(1, 'Add the button text').max(30);
const actionHref = z
  .string()
  .trim()
  .min(1, 'Add a link for the button')
  .max(300)
  .refine(isSafeLink, { message: 'Use a page on this site, like /search, or a full https:// address' });
const image = z.string().trim().min(1, 'Upload a picture').max(2000);
const imageAlt = z.string().trim().max(160);
const imageFocus = z.enum(HERO_IMAGE_FOCUS);
const isActive = z.boolean();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);

export const createHeroSlideSchema = z.object({
  title,
  eyebrow: optionalText(40).default(null),
  body: optionalText(200).default(null),
  actionLabel,
  actionHref,
  image,
  imageAlt: imageAlt.default(''),
  imageFocus: imageFocus.default('center'),
  isActive: isActive.default(true),
});

export type CreateHeroSlideInput = z.infer<typeof createHeroSlideSchema>;

export const updateHeroSlideSchema = z
  .object({
    title,
    eyebrow: optionalText(40),
    body: optionalText(200),
    actionLabel,
    actionHref,
    image,
    imageAlt,
    imageFocus,
    isActive,
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, { message: 'Nothing to update' });

export type UpdateHeroSlideInput = z.infer<typeof updateHeroSlideSchema>;

export const reorderHeroSlidesSchema = z.object({
  orderedIds: z.array(z.string().regex(OBJECT_ID, 'Invalid slide id')).min(1).max(50),
});

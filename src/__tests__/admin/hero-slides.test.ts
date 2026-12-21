import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '../../configs/prismaConfig';
import * as hero from '../../services/hero.service';
import { MAX_HERO_SLIDES } from '../../services/hero.rules';
import {
  createHeroSlideSchema,
  updateHeroSlideSchema,
  reorderHeroSlidesSchema,
} from '../../validators/hero.validator';

const slide = (title: string, extra: Record<string, unknown> = {}) =>
  hero.createSlide(
    createHeroSlideSchema.parse({
      title,
      actionLabel: 'Shop now',
      actionHref: '/search',
      image: '/banners/app.webp',
      ...extra,
    }),
  );

async function cleanup() {
  await prisma.heroSlide.deleteMany({});
}

describe('hero slides', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('adds new slides to the end', async () => {
    const a = await slide('A');
    const b = await slide('B');
    const c = await slide('C');

    expect(a.sortOrder).toBeLessThan(b.sortOrder);
    expect(b.sortOrder).toBeLessThan(c.sortOrder);
    expect((await hero.adminListSlides()).map((s) => s.title)).toEqual(['A', 'B', 'C']);
  });

  it('shows the home page only active slides, without admin-only fields', async () => {
    await slide('Visible');
    await slide('Hidden', { isActive: false });

    const shown = await hero.listActiveSlides();

    expect(shown.map((s) => s.title)).toEqual(['Visible']);
    expect(shown[0]).not.toHaveProperty('sortOrder');
    expect(shown[0]).not.toHaveProperty('isActive');
    expect(await hero.adminListSlides()).toHaveLength(2);
  });

  it('stores the key of an uploaded picture, never its presigned URL', async () => {
    const created = await slide('Uploaded', {
      image: 'https://bucket.example.r2.cloudflarestorage.com/hero/abc123.webp?X-Amz-Signature=deadbeef',
    });

    const stored = await prisma.heroSlide.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored.image).toBe('hero/abc123.webp');
  });

  it('reorders from a full list and refuses a partial or repeated one', async () => {
    const a = await slide('A');
    const b = await slide('B');
    const c = await slide('C');

    const reordered = await hero.reorderSlides([c.id, a.id, b.id]);
    expect(reordered.map((s) => s.title)).toEqual(['C', 'A', 'B']);

    await expect(hero.reorderSlides([a.id, b.id])).rejects.toMatchObject({ statusCode: 400 });
    await expect(hero.reorderSlides([a.id, a.id, b.id])).rejects.toMatchObject({ statusCode: 400 });
    expect((await hero.adminListSlides()).map((s) => s.title)).toEqual(['C', 'A', 'B']);
  });

  it('changes only the fields an update sends', async () => {
    const created = await slide('Before', { eyebrow: 'New in', body: 'Supporting copy' });

    const hidden = await hero.updateSlide(created.id, updateHeroSlideSchema.parse({ isActive: false }));
    expect(hidden).toMatchObject({ title: 'Before', eyebrow: 'New in', body: 'Supporting copy', isActive: false });

    const cleared = await hero.updateSlide(created.id, updateHeroSlideSchema.parse({ body: '' }));
    expect(cleared).toMatchObject({ eyebrow: 'New in', body: null });
  });

  it('caps the slider', async () => {
    for (let i = 0; i < MAX_HERO_SLIDES; i++) await slide(`Slide ${i}`);
    await expect(slide('One too many')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('answers 404 for a slide that does not exist, whatever the id looks like', async () => {
    await expect(hero.deleteSlide('not-an-id')).rejects.toMatchObject({ statusCode: 404 });
    await expect(hero.updateSlide('aaaaaaaaaaaaaaaaaaaaaaaa', { title: 'x' })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('deletes a slide', async () => {
    const created = await slide('Going');
    await hero.deleteSlide(created.id);
    expect(await hero.adminListSlides()).toHaveLength(0);
  });
});

describe('hero slide validation', () => {
  const base = { title: 'T', actionLabel: 'Go', actionHref: '/search', image: 'hero/a.webp' };

  it('accepts a page on this site or an https address, and nothing else', () => {
    for (const href of ['/search?sort=nearest', 'https://worldstreetgold.com/about']) {
      expect(createHeroSlideSchema.safeParse({ ...base, actionHref: href }).success).toBe(true);
    }
    for (const href of ['javascript:alert(1)', '//evil.example', 'http://plain.example', 'search', 'https://']) {
      expect(createHeroSlideSchema.safeParse({ ...base, actionHref: href }).success).toBe(false);
    }
  });

  it('requires a title, a button and a picture', () => {
    expect(createHeroSlideSchema.safeParse({ ...base, title: '  ' }).success).toBe(false);
    expect(createHeroSlideSchema.safeParse({ ...base, actionLabel: '' }).success).toBe(false);
    expect(createHeroSlideSchema.safeParse({ ...base, image: '' }).success).toBe(false);
  });

  it('refuses an empty update and a malformed order', () => {
    expect(updateHeroSlideSchema.safeParse({}).success).toBe(false);
    expect(reorderHeroSlidesSchema.safeParse({ orderedIds: ['nope'] }).success).toBe(false);
  });
});

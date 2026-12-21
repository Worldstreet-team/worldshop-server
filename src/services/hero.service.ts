import { globalLog as logger } from '../configs/loggerConfig';
import * as heroRepository from '../repositories/hero.repository';
import { discardImage, hasImage, toStoredImage, withImageUrl } from './hero.image.service';
import { incompleteOrder, sliderFull, slideNotFound } from './hero.errors';
import { hasRoomForAnother, listsEverySlideOnce, sortOrderAfter, sortOrderAt } from './hero.rules';
import type { CreateHeroSlideInput, UpdateHeroSlideInput } from '../validators/hero.validator';

async function requireSlide(id: string) {
  const slide = await heroRepository.findById(id);
  if (!slide) throw slideNotFound();
  return slide;
}

export async function listActiveSlides() {
  const slides = await heroRepository.findActive();
  const shown = await Promise.all(slides.map(withImageUrl));
  return shown.filter(hasImage);
}

export async function adminListSlides() {
  const slides = await heroRepository.findAll();
  return Promise.all(slides.map(withImageUrl));
}

export async function createSlide(input: CreateHeroSlideInput) {
  if (!hasRoomForAnother(await heroRepository.count())) throw sliderFull();

  const slide = await heroRepository.insert({
    ...input,
    image: toStoredImage(input.image),
    sortOrder: sortOrderAfter(await heroRepository.findHighestSortOrder()),
  });

  logger.info('[Hero] Slide created', { slideId: slide.id });
  return withImageUrl(slide);
}

export async function updateSlide(id: string, input: UpdateHeroSlideInput) {
  const current = await requireSlide(id);
  const changes = input.image === undefined ? input : { ...input, image: toStoredImage(input.image) };

  const slide = await heroRepository.updateById(current.id, changes);
  if (slide.image !== current.image) await discardImage(current.image);

  logger.info('[Hero] Slide updated', { slideId: slide.id, fields: Object.keys(input) });
  return withImageUrl(slide);
}

export async function deleteSlide(id: string): Promise<void> {
  const current = await requireSlide(id);

  await heroRepository.deleteById(current.id);
  await discardImage(current.image);

  logger.info('[Hero] Slide deleted', { slideId: current.id });
}

export async function reorderSlides(orderedIds: string[]) {
  if (!listsEverySlideOnce(orderedIds, await heroRepository.findIds())) throw incompleteOrder();

  await heroRepository.saveOrder(orderedIds.map((id, index) => ({ id, sortOrder: sortOrderAt(index) })));

  logger.info('[Hero] Slides reordered', { orderedIds });
  return adminListSlides();
}

export const MAX_HERO_SLIDES = 10;

const SORT_ORDER_STEP = 10;

export const hasRoomForAnother = (slideCount: number): boolean => slideCount < MAX_HERO_SLIDES;

export const sortOrderAfter = (highest: number | null): number =>
  highest === null ? 0 : highest + SORT_ORDER_STEP;

export const sortOrderAt = (index: number): number => index * SORT_ORDER_STEP;

export const listsEverySlideOnce = (orderedIds: string[], knownIds: string[]): boolean => {
  const known = new Set(knownIds);
  const given = new Set(orderedIds);
  return given.size === orderedIds.length && given.size === known.size && orderedIds.every((id) => known.has(id));
};

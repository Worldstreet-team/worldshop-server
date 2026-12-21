import createError from 'http-errors';
import { MAX_HERO_SLIDES } from './hero.rules';

export const slideNotFound = () => createError(404, 'Slide not found');

export const sliderFull = () =>
  createError(400, `You can add up to ${MAX_HERO_SLIDES} slides. Remove one before adding another.`);

export const incompleteOrder = () =>
  createError(400, 'The order must list every slide exactly once. Reload and try again.');

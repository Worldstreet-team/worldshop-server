import { Request, Response, NextFunction } from 'express';
import catchAsync from '../utils/catchAsync';
import * as heroService from '../services/hero.service';
import { MAX_HERO_SLIDES } from '../services/hero.rules';

export const list = catchAsync(async (_req: Request, res: Response, _next: NextFunction) => {
  const slides = await heroService.adminListSlides();
  res.status(200).json({ success: true, data: slides, meta: { max: MAX_HERO_SLIDES } });
});

export const create = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const slide = await heroService.createSlide(req.body);
  res.status(201).json({ success: true, data: slide, message: 'Slide added.' });
});

export const update = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const slide = await heroService.updateSlide(req.params.id as string, req.body);
  res.status(200).json({ success: true, data: slide, message: 'Slide updated.' });
});

export const remove = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  await heroService.deleteSlide(req.params.id as string);
  res.status(200).json({ success: true, message: 'Slide removed.' });
});

export const reorder = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const slides = await heroService.reorderSlides(req.body.orderedIds);
  res.status(200).json({ success: true, data: slides });
});

import { Request, Response, NextFunction } from 'express';
import catchAsync from '../utils/catchAsync';
import * as heroService from '../services/hero.service';

export const getSlides = catchAsync(async (_req: Request, res: Response, _next: NextFunction) => {
  const slides = await heroService.listActiveSlides();
  res.status(200).json({ success: true, data: slides });
});

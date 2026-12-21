import { Request, Response, NextFunction } from 'express';
import catchAsync from '../utils/catchAsync';
import createError from 'http-errors';
import * as categoryService from '../services/category.service';
import { getCategoryAttributes } from '../services/listing-standards.service';
import { z } from 'zod';

const featuredQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(12).default(4),
});

export const getCategoryAttributesHandler = catchAsync(
  async (req: Request, res: Response, _next: NextFunction) => {
    const attributes = await getCategoryAttributes(req.params.id as string);

    res.status(200).json({
      success: true,
      data: attributes,
    });
  },
);

export const getCategories = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const categories = await categoryService.getAllCategories();

  res.status(200).json({
    success: true,
    data: categories,
  });
});

export const getFeaturedCategories = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const { limit } = featuredQuerySchema.parse(req.query);
  const categories = await categoryService.getFeaturedCategories(limit);

  res.status(200).json({
    success: true,
    data: categories,
  });
});

export const getCategoryById = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const id = req.params.id as string;
  const category = await categoryService.getCategoryById(id);

  if (!category) {
    return next(createError(404, 'Category not found'));
  }

  res.status(200).json({
    success: true,
    data: category,
  });
});


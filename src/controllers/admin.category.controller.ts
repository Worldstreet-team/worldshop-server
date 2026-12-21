import { Request, Response, NextFunction } from 'express';
import catchAsync from '../utils/catchAsync';
import createError from 'http-errors';
import * as adminCategoryService from '../services/admin.category.service';
import {
  createCategorySchema,
  updateCategorySchema,
  adminCategoryQuerySchema,
  createAttributeSchema,
  updateAttributeSchema,
} from '../validators/admin.category.validator';

export const getCategories = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const { includeInactive } = adminCategoryQuerySchema.parse(req.query);
  const categories = await adminCategoryService.adminListCategories(includeInactive);

  res.status(200).json({
    success: true,
    data: categories,
  });
});

export const getCategory = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const id = req.params.id as string;
  const category = await adminCategoryService.getCategoryById(id);

  if (!category) {
    return next(createError(404, 'Category not found'));
  }

  res.status(200).json({
    success: true,
    data: category,
  });
});

export const createCategory = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const data = createCategorySchema.parse(req.body);
  const category = await adminCategoryService.createCategory(data);

  res.status(201).json({
    success: true,
    data: category,
    message: 'Category created successfully.',
  });
});

export const updateCategory = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const id = req.params.id as string;
  const existing = await adminCategoryService.getCategoryById(id);
  if (!existing) {
    return next(createError(404, 'Category not found'));
  }

  const data = updateCategorySchema.parse(req.body);
  const category = await adminCategoryService.updateCategory(id, data);

  res.status(200).json({
    success: true,
    data: category,
    message: 'Category updated successfully.',
  });
});

export const deleteCategory = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const id = req.params.id as string;
  const existing = await adminCategoryService.getCategoryById(id);
  if (!existing) {
    return next(createError(404, 'Category not found'));
  }

  const { moveProductsTo } = req.body as { moveProductsTo?: string };
  const result = await adminCategoryService.deleteCategory(id, moveProductsTo);

  const notes: string[] = [];
  if (result.deactivatedChildren) {
    notes.push(`${result.deactivatedChildren} subcategor${result.deactivatedChildren === 1 ? 'y was' : 'ies were'} deactivated with it`);
  }
  if (result.listingsNeedingRefile) {
    notes.push(`${result.listingsNeedingRefile} listing(s) need re-filing before they can be republished`);
  }

  res.status(200).json({
    success: true,
    data: result,
    message: ['Category deactivated.', ...notes].join(' '),
  });
});

export const getTree = catchAsync(async (req: Request, res: Response) => {
  const { includeInactive } = adminCategoryQuerySchema.parse(req.query);
  const tree = await adminCategoryService.adminCategoryTree(includeInactive);

  res.status(200).json({ success: true, data: tree });
});

export const getAttributes = catchAsync(async (req: Request, res: Response) => {
  const attributes = await adminCategoryService.listAttributes(req.params.id as string);
  res.status(200).json({ success: true, data: attributes });
});

export const createAttribute = catchAsync(async (req: Request, res: Response) => {
  const data = createAttributeSchema.parse(req.body);
  const attribute = await adminCategoryService.createAttribute(req.params.id as string, data);

  res.status(201).json({ success: true, data: attribute, message: 'Attribute added.' });
});

export const updateAttribute = catchAsync(async (req: Request, res: Response) => {
  const data = updateAttributeSchema.parse(req.body);
  const result = await adminCategoryService.updateAttribute(
    req.params.id as string,
    req.params.attributeId as string,
    data,
  );

  res.status(200).json({
    success: true,
    data: result.attribute,
    message: result.listingsNowInvalid
      ? `Attribute updated. ${result.listingsNowInvalid} existing listing(s) no longer meet this rule and cannot be republished until fixed.`
      : 'Attribute updated.',
  });
});

export const deleteAttribute = catchAsync(async (req: Request, res: Response) => {
  const result = await adminCategoryService.deleteAttribute(
    req.params.id as string,
    req.params.attributeId as string,
    req.query.force === 'true',
  );

  res.status(200).json({
    success: true,
    data: result,
    message: result.listingsCleared
      ? `Removed "${result.deleted}" and cleared it from ${result.listingsCleared} listing(s).`
      : `Removed "${result.deleted}".`,
  });
});

export const reorderAttributes = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const { orderedIds } = req.body as { orderedIds?: unknown };
  if (!Array.isArray(orderedIds) || orderedIds.some((id) => typeof id !== 'string')) {
    return next(createError(400, 'orderedIds must be an array of attribute ids'));
  }

  const attributes = await adminCategoryService.reorderAttributes(
    req.params.id as string,
    orderedIds as string[],
  );

  res.status(200).json({ success: true, data: attributes, message: 'Order updated.' });
});

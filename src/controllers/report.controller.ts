import { Request, Response } from 'express';
import createError from 'http-errors';
import catchAsync from '../utils/catchAsync';
import * as reportService from '../services/report.service';
import {
  reportQuerySchema,
  queueQuerySchema,
  actionReportSchema,
  dismissReportSchema,
} from '../validators/report.validator';

function userId(req: Request): string {
  if (!req.user?.id) throw createError(401, 'Authentication required');
  return req.user.id;
}

function reportId(req: Request): string {
  const id = String(req.params.id);
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw createError(400, 'Invalid report id');
  return id;
}

export const create = catchAsync(async (req: Request, res: Response) => {
  const report = await reportService.createReport(userId(req), req.body);

  res.status(201).json({
    success: true,
    data: { id: report.id, status: report.status },
    message: 'Thanks — our team will review this.',
  });
});

export const mine = catchAsync(async (req: Request, res: Response) => {
  const query = reportQuerySchema.parse(req.query);
  const { reports, total } = await reportService.listMyReports(userId(req), query);

  res.status(200).json({
    success: true,
    data: reports,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});

export const queue = catchAsync(async (req: Request, res: Response) => {
  const { targetType } = queueQuerySchema.parse(req.query);
  const entries = await reportService.listQueue({ targetType });

  res.status(200).json({ success: true, data: entries, meta: { openTargets: entries.length } });
});

export const list = catchAsync(async (req: Request, res: Response) => {
  const query = reportQuerySchema.parse(req.query);
  const { reports, total } = await reportService.listReports(query);

  res.status(200).json({
    success: true,
    data: reports,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});

export const stats = catchAsync(async (_req: Request, res: Response) => {
  res.status(200).json({ success: true, data: await reportService.reportStats() });
});

export const get = catchAsync(async (req: Request, res: Response) => {
  const detail = await reportService.getReport(reportId(req));
  res.status(200).json({ success: true, data: detail });
});

export const claim = catchAsync(async (req: Request, res: Response) => {
  const report = await reportService.claimReport(reportId(req), userId(req));
  res.status(200).json({ success: true, data: report, message: 'Report claimed for review' });
});

export const dismiss = catchAsync(async (req: Request, res: Response) => {
  const { note } = dismissReportSchema.parse(req.body);
  const result = await reportService.dismissReport(reportId(req), userId(req), note);

  res.status(200).json({
    success: true,
    data: result,
    message: `Dismissed ${result.dismissed} report(s) on this target.`,
  });
});

export const action = catchAsync(async (req: Request, res: Response) => {
  const { action: decision, note } = actionReportSchema.parse(req.body);
  const result = await reportService.actionReport(reportId(req), userId(req), decision, note);

  const extra =
    result.listingsHidden != null ? ` ${result.listingsHidden} listing(s) hidden.` : '';

  res.status(200).json({
    success: true,
    data: result,
    message: `${decision.replace(/_/g, ' ').toLowerCase()} applied. ${result.reportsClosed} report(s) closed.${extra}`,
  });
});

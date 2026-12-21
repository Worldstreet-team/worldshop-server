import { Router, Request, Response, NextFunction } from 'express';
import catchAsync from '../utils/catchAsync';
import { getUsdRates } from '../services/fx.service';

const router = Router();

router.get(
  '/usd',
  catchAsync(async (_req: Request, res: Response, _next: NextFunction) => {
    const data = await getUsdRates();
    res.set('Cache-Control', 'public, max-age=900');
    res.status(200).json({ success: true, data });
  }),
);

export default router;

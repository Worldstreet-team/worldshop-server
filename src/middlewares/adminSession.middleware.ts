import { Request, Response, NextFunction } from 'express';
import * as authService from '../services/auth.service';
import { ADMIN_SESSION_COOKIE } from '../utils/adminAuthTokens';
import { sessionCookieOptions } from '../controllers/auth.controller';

export async function requireAdminSession(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const raw = req.cookies?.[ADMIN_SESSION_COOKIE];

    if (!raw) {
      res.status(401).json({
        success: false,
        message: 'Admin authentication required. Please sign in.',
      });
      return;
    }

    const user = await authService.getSessionUser(raw);

    if (!user) {
      res.clearCookie(ADMIN_SESSION_COOKIE, sessionCookieOptions(req));
      res.status(401).json({
        success: false,
        message: 'Your admin session has expired. Please sign in again.',
      });
      return;
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({
      success: false,
      message: 'Invalid admin session. Please sign in again.',
    });
  }
}

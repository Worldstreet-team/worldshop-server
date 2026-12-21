import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as authController from '../controllers/auth.controller';
import { requireAdminSession } from '../middlewares/adminSession.middleware';
import { validate } from '../middlewares/validate.middleware';
import {
  authAdminLoginSchema,
  authForgotPasswordSchema,
  authResetPasswordSchema,
  authSetupPasswordSchema,
} from '../validators/auth.validator';

const router = Router();

const limiter = (max: number, message: string) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message },
  });

const loginLimiter = limiter(10, 'Too many sign-in attempts. Try again in 15 minutes.');
const forgotLimiter = limiter(5, 'Too many requests. Try again in 15 minutes.');
const tokenLimiter = limiter(10, 'Too many attempts. Try again in 15 minutes.');

router.post('/admin/login', loginLimiter, validate(authAdminLoginSchema), authController.adminLogin);
router.get('/admin/me', requireAdminSession, authController.adminMe);
router.post('/admin/logout', authController.adminLogout);

router.post('/forgot-password', forgotLimiter, validate(authForgotPasswordSchema), authController.forgotPassword);
router.post('/setup-password', tokenLimiter, validate(authSetupPasswordSchema), authController.setupPassword);
router.post('/reset-password', tokenLimiter, validate(authResetPasswordSchema), authController.resetPassword);

export default router;

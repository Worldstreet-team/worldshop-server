import { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { globalLog } from '../configs/loggerConfig';
import { NODE_ENV } from '../configs/envConfig';

export const createDynamicRateLimiter = (authenticatedMax: number, guestMax: number) => {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: (req: Request) => {
      const isAuthenticated = req.headers.authorization || req.headers['x-auth-token'];
      
      if (isAuthenticated) {
        return NODE_ENV === 'production' ? authenticatedMax : authenticatedMax * 10;
      }
      return NODE_ENV === 'production' ? guestMax : guestMax * 10;
    },
    message: {
      status: 'error',
      message: 'Rate limit exceeded. Consider signing in for higher limits.',
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req: Request, res: Response) => {
      const isAuthenticated = req.headers.authorization || req.headers['x-auth-token'];
      globalLog.warn(
        `Dynamic rate limit exceeded for ${isAuthenticated ? 'authenticated' : 'guest'} user from IP: ${req.ip} on route: ${req.originalUrl}`
      );
      res.status(429).json({
        status: 'error',
        message: 'Rate limit exceeded. Consider signing in for higher limits.',
      });
    },
  });
};

export const rateLimitInfo = (req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-RateLimit-Policy', 'Dynamic based on authentication');
  res.setHeader('X-RateLimit-Environment', NODE_ENV || 'development');
  
  next();
};

export const skipRateLimitFor = (paths: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (paths.some(path => req.path.startsWith(path))) {
      return next();
    }
    
    if (NODE_ENV !== 'production' && (req.ip === '127.0.0.1' || req.ip === '::1')) {
      return next();
    }
    
    next();
  };
};

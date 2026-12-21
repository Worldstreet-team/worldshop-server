import { Request } from 'express';

export interface JwtPayload {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'CUSTOMER' | 'ADMIN';
}

export interface StoreContext {
  id: string;
  slug: string;
  status: 'DRAFT' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | 'SUSPENDED' | 'BANNED';
  country: string;
  state: string;
  city: string | null;
}

export interface MallContext {
  id: string;
  slug: string;
  status: 'DRAFT' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | 'SUSPENDED' | 'BANNED';
  country: string;
  state: string;
  city: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
      store?: StoreContext;
      mall?: MallContext;
    }
  }
}

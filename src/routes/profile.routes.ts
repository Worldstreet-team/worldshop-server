import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { updateProfileSchema } from '../validators/profile.validator';
import * as profileController from '../controllers/profile.controller';

const router = Router();

router.use(requireAuth);

router.get('/', profileController.getProfile);

router.patch('/', validate(updateProfileSchema), profileController.updateProfile);

export default router;

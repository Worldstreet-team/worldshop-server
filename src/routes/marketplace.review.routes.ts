import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { updateReviewSchema, vendorReplySchema } from '../validators/marketplace.review.validator';
import * as reviewController from '../controllers/marketplace.review.controller';

const router = Router();

router.patch('/:id', requireAuth, validate(updateReviewSchema), reviewController.update);
router.delete('/:id', requireAuth, reviewController.remove);

router.post('/:id/reply', requireAuth, validate(vendorReplySchema), reviewController.reply);
router.delete('/:id/reply', requireAuth, reviewController.removeReply);

export default router;

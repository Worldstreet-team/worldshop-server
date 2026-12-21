import { Router } from 'express';
import * as adminHeroController from '../controllers/admin.hero.controller';
import { validate } from '../middlewares/validate.middleware';
import {
  createHeroSlideSchema,
  updateHeroSlideSchema,
  reorderHeroSlidesSchema,
} from '../validators/hero.validator';

const router = Router();

router.get('/', adminHeroController.list);
router.post('/', validate(createHeroSlideSchema), adminHeroController.create);
router.put('/order', validate(reorderHeroSlidesSchema), adminHeroController.reorder);
router.patch('/:id', validate(updateHeroSlideSchema), adminHeroController.update);
router.delete('/:id', adminHeroController.remove);

export default router;

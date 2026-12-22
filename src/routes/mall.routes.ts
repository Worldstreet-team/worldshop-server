import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { requireMall, requireSubstore } from '../middlewares/store.middleware';
import {
  createMallSchema,
  updateMallSchema,
  createSubstoreSchema,
  updateSubstoreSchema,
  setFeaturedSchema,
} from '../validators/mall.validator';
import { createListingSchema, updateListingSchema } from '../validators/listing.validator';
import * as mallController from '../controllers/mall.controller';
import * as listingController from '../controllers/listing.controller';
import * as uploadController from '../controllers/upload.controller';
import {
  uploadProductImages as uploadListingImages,
  handleMulterError,
} from '../middlewares/upload.middleware';

const router = Router();

router.get('/plans', mallController.listPlans);
router.get('/', mallController.listPublic);

router.post('/', requireAuth, validate(createMallSchema), mallController.create);
router.get('/me', requireAuth, mallController.getMine);
router.patch('/me', requireAuth, validate(updateMallSchema), mallController.updateMine);

router.get('/me/subscription', requireAuth, mallController.getMySubscription);
router.post('/me/subscription/charge', requireAuth, mallController.chargeMySubscription);
router.post('/me/subscription/cancel', requireAuth, mallController.cancelMySubscription);
router.post('/me/subscription/resume', requireAuth, mallController.resumeMySubscription);

router.post(
  '/me/upload/images',
  requireAuth,
  requireMall,
  uploadListingImages,
  handleMulterError,
  uploadController.uploadOwnImages,
);
router.delete('/me/upload/images', requireAuth, requireMall, uploadController.deleteOwnImages);

router.put(
  '/me/featured',
  requireAuth,
  requireMall,
  validate(setFeaturedSchema),
  mallController.setFeatured,
);

router.get('/me/listings', requireAuth, requireMall, mallController.listMallListings);
router.get('/me/substores', requireAuth, requireMall, mallController.listSubstores);
router.post(
  '/me/substores',
  requireAuth,
  requireMall,
  validate(createSubstoreSchema),
  mallController.createSubstore,
);
router.get('/me/substores/:substoreId', requireAuth, requireMall, mallController.getSubstore);
router.patch(
  '/me/substores/:substoreId',
  requireAuth,
  requireMall,
  validate(updateSubstoreSchema),
  mallController.updateSubstore,
);
router.delete('/me/substores/:substoreId', requireAuth, requireMall, mallController.archiveSubstore);
router.post(
  '/me/substores/:substoreId/restore',
  requireAuth,
  requireMall,
  mallController.restoreSubstore,
);

const listings = Router({ mergeParams: true });
listings.use(requireAuth, requireMall, requireSubstore);

listings.post('/upload/images', uploadListingImages, handleMulterError, uploadController.uploadOwnImages);
listings.delete('/upload/images', uploadController.deleteOwnImages);

listings.get('/form-spec', listingController.formSpec);
listings.get('/', listingController.listMine);
listings.post('/', validate(createListingSchema), listingController.create);
listings.get('/:id', listingController.getMine);
listings.patch('/:id', validate(updateListingSchema), listingController.update);
listings.delete('/:id', listingController.remove);
listings.post('/:id/publish', listingController.publish);
listings.post('/:id/unpublish', listingController.unpublish);

router.use('/me/substores/:substoreId/listings', listings);

router.get('/:slug', mallController.getBySlug);

export default router;

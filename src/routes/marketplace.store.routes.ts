import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { requireStore } from '../middlewares/store.middleware';
import { createStoreSchema, updateStoreSchema } from '../validators/store.validator';
import { createListingSchema, updateListingSchema } from '../validators/listing.validator';
import * as storeController from '../controllers/marketplace.store.controller';
import * as listingController from '../controllers/listing.controller';
import * as reviewController from '../controllers/marketplace.review.controller';
import * as uploadController from '../controllers/upload.controller';
import {
  uploadProductImages as uploadListingImages,
  handleMulterError,
} from '../middlewares/upload.middleware';

const router = Router();

router.get('/plans', storeController.listPlans);
router.get('/', storeController.listPublic);

router.post('/', requireAuth, validate(createStoreSchema), storeController.create);
router.get('/me', requireAuth, storeController.getMine);
router.patch('/me', requireAuth, validate(updateStoreSchema), storeController.updateMine);

router.get('/me/dashboard', requireAuth, storeController.dashboard);
router.get('/me/reviews', requireAuth, requireStore, reviewController.listMine);
router.get('/me/subscription', requireAuth, storeController.getMySubscription);
router.post('/me/subscription/charge', requireAuth, storeController.chargeMySubscription);
router.post('/me/subscription/cancel', requireAuth, storeController.cancelMySubscription);
router.post('/me/subscription/resume', requireAuth, storeController.resumeMySubscription);

const listings = Router();
listings.use(requireAuth, requireStore);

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

router.use('/me/listings', listings);

router.get('/:slug/reviews', reviewController.listForStore);
router.get('/:slug/listings', storeController.publicStoreListings);

router.get('/:slug', storeController.getBySlug);

export default router;

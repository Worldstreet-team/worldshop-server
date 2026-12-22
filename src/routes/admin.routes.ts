import { Router } from 'express';
import { requireAdminSession } from '../middlewares/adminSession.middleware';
import * as adminCategoryController from '../controllers/admin.category.controller';
import * as marketplaceReviewController from '../controllers/marketplace.review.controller';
import * as reportController from '../controllers/report.controller';
import * as adminUserController from '../controllers/admin.user.controller';
import * as adminBillingController from '../controllers/admin.billing.controller';
import * as uploadController from '../controllers/upload.controller';
import { uploadProductImages, handleMulterError } from '../middlewares/upload.middleware';
import adminHeroRoutes from './admin.hero.routes';

const router = Router();

router.use(requireAdminSession);

router.get('/reports/queue', reportController.queue);
router.get('/reports/stats', reportController.stats);
router.get('/reports', reportController.list);
router.get('/reports/:id', reportController.get);
router.patch('/reports/:id/claim', reportController.claim);
router.post('/reports/:id/dismiss', reportController.dismiss);
router.post('/reports/:id/action', reportController.action);

router.patch('/reviews/:id/status', marketplaceReviewController.setStatus);

router.get('/categories', adminCategoryController.getCategories);
router.get('/categories/tree', adminCategoryController.getTree);
router.get('/categories/:id', adminCategoryController.getCategory);
router.post('/categories', adminCategoryController.createCategory);
router.put('/categories/:id', adminCategoryController.updateCategory);
router.delete('/categories/:id', adminCategoryController.deleteCategory);

router.get('/categories/:id/attributes', adminCategoryController.getAttributes);
router.post('/categories/:id/attributes', adminCategoryController.createAttribute);
router.put('/categories/:id/attributes/order', adminCategoryController.reorderAttributes);
router.patch('/categories/:id/attributes/:attributeId', adminCategoryController.updateAttribute);
router.delete('/categories/:id/attributes/:attributeId', adminCategoryController.deleteAttribute);

router.post('/upload/images', uploadProductImages, handleMulterError, uploadController.adminUploadImages);
router.delete('/upload/images', uploadController.adminDeleteImages);

router.use('/hero-slides', adminHeroRoutes);

router.get('/users', adminUserController.listUsers);
router.patch('/users/:id/role', adminUserController.updateUserRole);
router.post('/users/:id/resend-setup', adminUserController.resendSetup);

router.get('/billing/plans', adminBillingController.listPlans);
router.post('/billing/plans', adminBillingController.createPlan);
router.patch('/billing/plans/:id', adminBillingController.updatePlan);
router.get('/billing/revenue', adminBillingController.revenue);

export default router;

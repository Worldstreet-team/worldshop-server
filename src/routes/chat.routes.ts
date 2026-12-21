import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { startConversationSchema, sendMessageSchema } from '../validators/chat.validator';
import * as chatController from '../controllers/chat.controller';

const router = Router();

router.use(requireAuth);

router.get('/unread', chatController.unread);

router.get('/', chatController.list);
router.post('/', validate(startConversationSchema), chatController.start);

router.get('/:id', chatController.get);
router.post('/:id/messages', validate(sendMessageSchema), chatController.send);
router.post('/:id/read', chatController.read);
router.post('/:id/archive', chatController.archive);

export default router;

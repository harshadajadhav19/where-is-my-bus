import { Router, Response } from 'express';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import { dataStore, nextId } from '../db/store';

const router = Router();

// GET /api/notifications
router.get('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const userNotifications = dataStore.notifications
    .filter(n => n.user_id === user.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const unreadCount = userNotifications.filter(n => !n.is_read).length;

  return res.json({
    success: true,
    data: userNotifications,
    notifications: userNotifications,
    unreadCount
  });
});

// POST /api/notifications/read and /api/notifications/read-all
router.post(['/read', '/read-all'], authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  dataStore.notifications
    .filter(n => n.user_id === user.id)
    .forEach(n => {
      n.is_read = true;
    });
  dataStore.saveToDisk();

  return res.json({ success: true, message: 'All notifications marked as read.' });
});

// POST /api/notifications/:id/read
router.post('/:id/read', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const notifId = Number(req.params.id);
  const notification = dataStore.notifications.find(n => n.id === notifId && n.user_id === user.id);

  if (!notification) {
    return res.status(404).json({ success: false, message: 'Notification not found.' });
  }

  notification.is_read = true;
  dataStore.saveToDisk();
  return res.json({ success: true, notification });
});

// POST /api/notifications/fcm-token
router.post('/fcm-token', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { token, platform } = req.body;
  if (!token || !String(token).trim()) {
    return res.status(400).json({ success: false, message: 'FCM token is required.' });
  }
  const cleanToken = String(token).trim();
  const existing = dataStore.fcmTokens.find(t => t.token === cleanToken);
  if (existing) {
    existing.user_id = user.id;
    existing.platform = String(platform || 'android');
    existing.updated_at = new Date().toISOString();
  } else {
    dataStore.fcmTokens.push({
      id: nextId(dataStore.fcmTokens),
      user_id: user.id,
      token: cleanToken,
      platform: String(platform || 'android'),
      updated_at: new Date().toISOString()
    });
  }
  dataStore.saveToDisk();
  return res.json({ success: true, message: 'FCM token registered.' });
});

// DELETE /api/notifications/fcm-token
router.delete('/fcm-token', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const cleanToken = req.body?.token ? String(req.body.token).trim() : null;
  dataStore.fcmTokens = dataStore.fcmTokens.filter(
    t => !(t.user_id === user.id && (!cleanToken || t.token === cleanToken))
  );
  dataStore.saveToDisk();
  return res.json({ success: true, message: 'FCM token removed.' });
});

export default router;

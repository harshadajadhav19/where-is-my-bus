import { Router, Response } from 'express';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import { AnnouncementEntity, dataStore, nextId, UserEntity } from '../db/store';
import {
  getCoordinatorAssignedBusId,
  getUserAssignedBusId,
  hasCoordinatorPermission,
  logAudit,
  pushNotification
} from '../services/permissions.service';

const router = Router();

function enrichAnnouncement(a: AnnouncementEntity) {
  const author = dataStore.users.find(u => u.id === a.created_by_user_id);
  const bus = a.bus_id ? dataStore.buses.find(b => b.id === a.bus_id) : null;
  return {
    ...a,
    created_by_name: author?.full_name || 'Transport Administration',
    bus_number: bus?.bus_number || null
  };
}

function isAnnouncementVisibleToUser(a: AnnouncementEntity, user: UserEntity): boolean {
  if (user.role === 'ADMIN' || a.created_by_user_id === user.id) return true;
  const userBusId = getUserAssignedBusId(user);
  if (a.bus_id && userBusId && a.bus_id !== userBusId) {
    return false;
  }
  switch (a.audience) {
    case 'ALL':
      return true;
    case 'STUDENTS':
      return user.role === 'STUDENT';
    case 'DRIVERS':
      return user.role === 'DRIVER';
    case 'STAFF':
      return user.role === 'STAFF';
    case 'PARENTS':
      return user.role === 'PARENT';
    case 'COORDINATORS':
      return user.role === 'COORDINATOR';
    case 'BUS_SPECIFIC':
      return Boolean(a.bus_id && userBusId === a.bus_id);
    default:
      return true;
  }
}

function getTargetUsersForAnnouncement(a: AnnouncementEntity): UserEntity[] {
  return dataStore.users.filter(u => {
    if (!u.is_active || u.id === a.created_by_user_id) return false;
    return isAnnouncementVisibleToUser(a, u);
  });
}

// GET /api/announcements
router.get('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const canCreate =
    user.role === 'ADMIN' ||
    (user.role === 'COORDINATOR' && hasCoordinatorPermission(user, 'can_create_announcements'));

  const list = dataStore.announcements
    .filter(a => isAnnouncementVisibleToUser(a, user))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map(enrichAnnouncement);

  return res.json({
    success: true,
    canCreate,
    data: list
  });
});

// POST /api/announcements
router.post('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    if (user.role !== 'ADMIN' && user.role !== 'COORDINATOR') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Only Admin or authorized Coordinator can create announcements.'
      });
    }

    if (user.role === 'COORDINATOR' && !hasCoordinatorPermission(user, 'can_create_announcements')) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied: Admin has not authorized you to post announcements.'
      });
    }

    const { title, message, audience, bus_id, priority } = req.body;
    if (!title || !String(title).trim() || !message || !String(message).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Announcement title and message are required.'
      });
    }

    const validAudiences = [
      'ALL',
      'STUDENTS',
      'DRIVERS',
      'STAFF',
      'PARENTS',
      'COORDINATORS',
      'BUS_SPECIFIC'
    ] as const;
    const requestedAudience = validAudiences.includes(audience) ? audience : 'ALL';

    let targetBusId: number | null = bus_id ? Number(bus_id) : null;
    if (user.role === 'COORDINATOR') {
      // Scope coordinator announcements to their own assigned bus
      const coordBusId = getCoordinatorAssignedBusId(user.id);
      if (coordBusId) {
        targetBusId = coordBusId;
      }
    }

    const item: AnnouncementEntity = {
      id: nextId(dataStore.announcements),
      created_by_user_id: user.id,
      created_by_role: user.role as 'ADMIN' | 'COORDINATOR',
      title: String(title).trim(),
      message: String(message).trim(),
      audience: requestedAudience,
      bus_id: targetBusId,
      priority: ['NORMAL', 'IMPORTANT', 'URGENT'].includes(priority) ? priority : 'NORMAL',
      created_at: new Date().toISOString()
    };

    dataStore.announcements.unshift(item);

    // Dispatch via existing notifications infrastructure
    const recipients = getTargetUsersForAnnouncement(item);
    for (const recipient of recipients) {
      pushNotification({
        user_id: recipient.id,
        bus_id: targetBusId,
        title: `📢 ${item.title}`,
        message: item.message,
        type: 'ANNOUNCEMENT'
      });
    }

    logAudit({
      actor_user_id: user.id,
      action: 'CREATE_ANNOUNCEMENT',
      target_type: 'ANNOUNCEMENT',
      target_id: item.id,
      details: `Posted "${item.title}" to ${item.audience}${
        targetBusId ? ` (Bus #${targetBusId})` : ''
      } (${recipients.length} users notified).`,
      ip_address: req.ip
    });

    dataStore.saveToDisk();
    return res.status(201).json({
      success: true,
      message: `Announcement published to ${recipients.length} recipient(s).`,
      announcement: enrichAnnouncement(item)
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE /api/announcements/:id
router.delete('/:id', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const id = Number(req.params.id);
  const idx = dataStore.announcements.findIndex(a => a.id === id);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Announcement not found.' });
  }
  const item = dataStore.announcements[idx];
  if (user.role !== 'ADMIN' && item.created_by_user_id !== user.id) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Only Admin or the announcement author can delete it.'
    });
  }

  dataStore.announcements.splice(idx, 1);
  dataStore.saveToDisk();
  return res.json({ success: true, message: 'Announcement deleted.' });
});

export default router;

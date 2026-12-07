import { Router, Response } from 'express';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import { upload } from '../middleware/upload';
import { dataStore, nextId } from '../db/store';
import {
  getCoordinatorAssignedBusId,
  getUserAssignedBusId,
  hasCoordinatorPermission,
  logAudit
} from '../services/permissions.service';

const router = Router();

function enrichLostFoundItem(item: (typeof dataStore.lostFound)[number]) {
  const user = dataStore.users.find(u => u.id === item.user_id);
  const bus = item.bus_id ? dataStore.buses.find(b => b.id === item.bus_id) : null;
  const resolver = item.resolved_by_admin_id
    ? dataStore.users.find(u => u.id === item.resolved_by_admin_id)
    : null;
  return {
    ...item,
    reporter_name: user?.full_name || 'Anonymous',
    reporter_role: user?.role || null,
    reporter_phone: user?.phone || '',
    bus_number: bus?.bus_number || 'Unassigned',
    resolved_by_name: resolver?.full_name || null
  };
}

// GET /api/lost-found
router.get('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const busIdFilter = req.query.bus_id ? Number(req.query.bus_id) : null;
  const typeFilter = req.query.type ? String(req.query.type).toUpperCase() : null;
  const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : null;

  let items = [...dataStore.lostFound];
  if (busIdFilter) {
    items = items.filter(i => i.bus_id === busIdFilter);
  }
  if (typeFilter && typeFilter !== 'ALL') {
    items = items.filter(i => i.type === typeFilter);
  }
  if (statusFilter && statusFilter !== 'ALL') {
    items = items.filter(i => i.status === statusFilter);
  }

  items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const canManage =
    user.role === 'ADMIN' ||
    (user.role === 'COORDINATOR' && hasCoordinatorPermission(user, 'can_manage_lost_found'));

  return res.json({
    success: true,
    canManage,
    data: items.map(enrichLostFoundItem),
    items: items.map(enrichLostFoundItem)
  });
});

// POST /api/lost-found
router.post('/', authenticate, upload.single('photo'), (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const { type, title, description, item_date, bus_id, bus_number, contact_details } = req.body;

    if (!type || !title || !String(title).trim()) {
      return res.status(400).json({ success: false, message: 'Type and title are required.' });
    }

    let resolvedBusId: number | null = bus_id ? Number(bus_id) : null;
    if (!resolvedBusId && bus_number) {
      const cleanBusNum = String(bus_number).trim().toUpperCase();
      const foundBus = dataStore.buses.find(b => b.bus_number.toUpperCase() === cleanBusNum);
      if (foundBus) resolvedBusId = foundBus.id;
    }
    if (!resolvedBusId) {
      resolvedBusId = getUserAssignedBusId(user);
    }

    const newItem = {
      id: nextId(dataStore.lostFound),
      user_id: user.id,
      bus_id: resolvedBusId,
      type: type === 'FOUND' ? ('FOUND' as const) : ('LOST' as const),
      title: String(title).trim(),
      description: String(description || '').trim(),
      item_date: item_date || new Date().toISOString().slice(0, 10),
      contact_details: contact_details ? String(contact_details).trim() : user.phone || null,
      photo_url: req.file ? `/uploads/${req.file.filename}` : null,
      status: 'OPEN' as const,
      resolved_by_admin_id: null,
      resolution_note: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    dataStore.lostFound.unshift(newItem);
    logAudit({
      actor_user_id: user.id,
      action: 'CREATE_LOST_FOUND',
      target_type: 'LOST_FOUND',
      target_id: newItem.id,
      details: `${user.role} reported ${newItem.type} item "${newItem.title}".`,
      ip_address: req.ip
    });
    dataStore.saveToDisk();

    return res.status(201).json({
      success: true,
      message: 'Report submitted successfully.',
      item: enrichLostFoundItem(newItem)
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// PUT /api/lost-found/:id (Update lost & found item)
router.put('/:id', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const itemId = Number(req.params.id);
  const item = dataStore.lostFound.find(i => i.id === itemId);

  if (!item) {
    return res.status(404).json({ success: false, message: 'Item not found.' });
  }

  const coordBusId = user.role === 'COORDINATOR' ? getCoordinatorAssignedBusId(user.id) : null;
  const isPermittedCoord =
    user.role === 'COORDINATOR' &&
    hasCoordinatorPermission(user, 'can_manage_lost_found') &&
    (!item.bus_id || !coordBusId || item.bus_id === coordBusId);

  if (user.role !== 'ADMIN' && !isPermittedCoord && item.user_id !== user.id) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: You do not have permission to update this Lost & Found item.'
    });
  }

  const { type, title, description, item_date, bus_id, contact_details, status, resolution_note } =
    req.body;

  if (type === 'LOST' || type === 'FOUND') item.type = type;
  if (title && String(title).trim()) item.title = String(title).trim();
  if (description !== undefined) item.description = String(description).trim();
  if (item_date) item.item_date = String(item_date);
  if (bus_id !== undefined) item.bus_id = bus_id ? Number(bus_id) : null;
  if (contact_details !== undefined) item.contact_details = String(contact_details).trim() || null;
  if (status === 'OPEN' || status === 'RESOLVED') {
    item.status = status;
    if (status === 'RESOLVED') {
      item.resolved_by_admin_id = user.id;
    }
  }
  if (resolution_note !== undefined) item.resolution_note = String(resolution_note).trim() || null;
  item.updated_at = new Date().toISOString();

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: 'Lost & Found item updated.',
    item: enrichLostFoundItem(item)
  });
});

// POST /api/lost-found/:id/resolve (Admin or authorized Coordinator)
router.post('/:id/resolve', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const itemId = Number(req.params.id);
  const item = dataStore.lostFound.find(i => i.id === itemId);

  if (!item) {
    return res.status(404).json({ success: false, message: 'Item not found.' });
  }

  const coordBusId = user.role === 'COORDINATOR' ? getCoordinatorAssignedBusId(user.id) : null;
  const isPermittedCoord =
    user.role === 'COORDINATOR' &&
    hasCoordinatorPermission(user, 'can_manage_lost_found') &&
    (!item.bus_id || !coordBusId || item.bus_id === coordBusId);

  if (user.role !== 'ADMIN' && !isPermittedCoord) {
    return res.status(403).json({
      success: false,
      message: 'Only Admin or an authorized Coordinator for this bus can resolve items.'
    });
  }

  const { resolution_note } = req.body;
  item.status = 'RESOLVED';
  item.resolved_by_admin_id = user.id;
  item.resolution_note = resolution_note || `Resolved by ${user.role.toLowerCase()}`;
  item.updated_at = new Date().toISOString();

  logAudit({
    actor_user_id: user.id,
    action: 'RESOLVE_LOST_FOUND',
    target_type: 'LOST_FOUND',
    target_id: item.id,
    details: `Resolved Lost & Found item "${item.title}".`,
    ip_address: req.ip
  });
  dataStore.saveToDisk();

  return res.json({ success: true, message: 'Item marked as resolved.', item: enrichLostFoundItem(item) });
});

export default router;

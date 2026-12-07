import { Router, Response } from 'express';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import { dataStore, nextId } from '../db/store';
import {
  getCoordinatorAssignedBusId,
  getUserAssignedBusId,
  hasCoordinatorPermission,
  logAudit,
  pushNotification
} from '../services/permissions.service';

const router = Router();

function enrichComplaint(c: (typeof dataStore.complaints)[number]) {
  const author = dataStore.users.find(u => u.id === c.user_id);
  const bus = c.bus_id ? dataStore.buses.find(b => b.id === c.bus_id) : null;
  const resolver = c.resolved_by_user_id
    ? dataStore.users.find(u => u.id === c.resolved_by_user_id)
    : null;
  const approver = c.approved_by_admin_id
    ? dataStore.users.find(u => u.id === c.approved_by_admin_id)
    : null;
  return {
    ...c,
    approval_status: c.approval_status || 'PENDING',
    user_name: author?.full_name || 'User',
    user_phone: author?.phone || '',
    user_email: author?.email || '',
    bus_number: bus?.bus_number || 'General',
    resolved_by_name: resolver?.full_name || null,
    approved_by_name: approver?.full_name || null
  };
}

// GET /api/complaints
router.get('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : null;
  const approvalFilter = req.query.approval_status
    ? String(req.query.approval_status).toUpperCase()
    : null;
  const roleFilter = req.query.role ? String(req.query.role).toUpperCase() : null;
  const busFilter = req.query.bus_id ? Number(req.query.bus_id) : null;

  let list = [...dataStore.complaints];
  let canManage = false;
  let canApprove = false;

  if (user.role === 'ADMIN') {
    canManage = true;
    canApprove = true;
  } else if (user.role === 'COORDINATOR') {
    const allowed = hasCoordinatorPermission(user, 'can_manage_complaints');
    const assignedBusId = getCoordinatorAssignedBusId(user.id);
    if (allowed && assignedBusId) {
      canManage = true;
      // Coordinator sees ONLY Admin-approved complaints for their bus, plus their own complaints
      list = list.filter(
        c =>
          c.user_id === user.id ||
          (c.bus_id === assignedBusId && c.approval_status === 'APPROVED')
      );
    } else {
      list = list.filter(c => c.user_id === user.id);
    }
  } else if (user.role === 'DRIVER') {
    const driverBusId = getUserAssignedBusId(user);
    // Drivers see their own complaints + Admin-approved complaints for their bus
    list = list.filter(
      c =>
        c.user_id === user.id ||
        (driverBusId && c.bus_id === driverBusId && c.approval_status === 'APPROVED')
    );
  } else {
    // Student / Staff / Parent see ONLY their own complaints
    list = list.filter(c => c.user_id === user.id);
  }

  if (approvalFilter && approvalFilter !== 'ALL') {
    list = list.filter(c => (c.approval_status || 'PENDING') === approvalFilter);
  }
  if (statusFilter && statusFilter !== 'ALL') {
    list = list.filter(c => c.status === statusFilter);
  }
  if (roleFilter && roleFilter !== 'ALL') {
    list = list.filter(c => c.user_role === roleFilter);
  }
  if (busFilter) {
    list = list.filter(c => c.bus_id === busFilter);
  }

  list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return res.json({
    success: true,
    canManage,
    canApprove,
    data: list.map(enrichComplaint)
  });
});

// POST /api/complaints
router.post('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    if (user.role === 'ADMIN') {
      return res.status(400).json({
        success: false,
        message: 'Admins manage complaints rather than submitting user complaints.'
      });
    }

    const { category, subject, description, bus_id } = req.body;
    if (!category || !String(category).trim() || !subject || !String(subject).trim() || !description || !String(description).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Complaint category, subject, and description are required.'
      });
    }

    const resolvedBusId = bus_id ? Number(bus_id) : getUserAssignedBusId(user);
    const now = new Date().toISOString();

    const newComplaint = {
      id: nextId(dataStore.complaints),
      user_id: user.id,
      user_role: user.role as 'STUDENT' | 'DRIVER' | 'STAFF' | 'PARENT' | 'COORDINATOR',
      bus_id: resolvedBusId,
      category: String(category).trim(),
      subject: String(subject).trim(),
      description: String(description).trim(),
      approval_status: 'PENDING' as const,
      approved_by_admin_id: null,
      approval_note: null,
      approved_at: null,
      status: 'PENDING' as const,
      resolution_note: null,
      resolved_by_user_id: null,
      resolved_at: null,
      created_at: now,
      updated_at: now
    };

    dataStore.complaints.unshift(newComplaint);

    const bus = resolvedBusId ? dataStore.buses.find(b => b.id === resolvedBusId) : null;
    const busLabel = bus?.bus_number || 'General Transport';

    // Notify ONLY Admins initially — complaint must be approved by Admin before other modules see it
    for (const admin of dataStore.users.filter(u => u.role === 'ADMIN' && u.is_active)) {
      pushNotification({
        user_id: admin.id,
        bus_id: resolvedBusId,
        title: `New ${user.role} Complaint Pending Approval`,
        message: `${user.full_name} (${busLabel}): ${newComplaint.subject}`,
        type: 'COMPLAINT'
      });
    }

    logAudit({
      actor_user_id: user.id,
      action: 'SUBMIT_COMPLAINT',
      target_type: 'COMPLAINT',
      target_id: newComplaint.id,
      details: `${user.role} submitted complaint "${newComplaint.subject}" (${newComplaint.category}) for ${busLabel} (Pending Admin Approval).`,
      ip_address: req.ip
    });

    dataStore.saveToDisk();
    return res.status(201).json({
      success: true,
      message: 'Complaint submitted for Admin approval.',
      complaint: enrichComplaint(newComplaint)
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// PATCH & POST /api/complaints/:id/approval (Admin ONLY)
function handleApprovalUpdate(req: AuthenticatedRequest, res: Response) {
  const user = req.user!;
  if (user.role !== 'ADMIN') {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Only Admin can approve or reject complaints.'
    });
  }

  const id = Number(req.params.id);
  const { approval_status, approval_note } = req.body;
  const decision = String(approval_status || '').toUpperCase();

  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    return res.status(400).json({
      success: false,
      message: 'approval_status must be APPROVED or REJECTED.'
    });
  }

  const complaint = dataStore.complaints.find(c => c.id === id);
  if (!complaint) {
    return res.status(404).json({ success: false, message: 'Complaint not found.' });
  }

  const now = new Date().toISOString();
  complaint.approval_status = decision as 'APPROVED' | 'REJECTED';
  complaint.approved_by_admin_id = user.id;
  complaint.approved_at = now;
  complaint.approval_note = approval_note ? String(approval_note).trim() : null;
  complaint.updated_at = now;

  // Notify complaint author
  pushNotification({
    user_id: complaint.user_id,
    bus_id: complaint.bus_id,
    title: decision === 'APPROVED' ? 'Complaint Approved ✅' : 'Complaint Rejected ❌',
    message: `Your complaint "${complaint.subject}" was ${decision.toLowerCase()} by Admin.${
      complaint.approval_note ? ` Note: ${complaint.approval_note}` : ''
    }`,
    type: 'COMPLAINT'
  });

  // Once approved by Admin, make visible & notify authorized Coordinator and Driver for that bus
  if (decision === 'APPROVED' && complaint.bus_id) {
    const bus = dataStore.buses.find(b => b.id === complaint.bus_id);
    const busLabel = bus?.bus_number || `Bus #${complaint.bus_id}`;

    const coords = dataStore.coordinatorProfiles.filter(c => c.assigned_bus_id === complaint.bus_id);
    for (const cp of coords) {
      const coordUser = dataStore.users.find(u => u.id === cp.user_id && u.is_active);
      if (coordUser && coordUser.id !== complaint.user_id && hasCoordinatorPermission(coordUser, 'can_manage_complaints')) {
        pushNotification({
          user_id: coordUser.id,
          bus_id: complaint.bus_id,
          title: `Approved Complaint (${busLabel})`,
          message: `${complaint.category}: ${complaint.subject}`,
          type: 'COMPLAINT'
        });
      }
    }

    const driverProf = dataStore.driverProfiles.find(
      d => d.assigned_bus_id === complaint.bus_id || d.user_id === bus?.driver_user_id
    );
    if (driverProf && driverProf.user_id !== complaint.user_id) {
      pushNotification({
        user_id: driverProf.user_id,
        bus_id: complaint.bus_id,
        title: `Approved Bus Complaint (${busLabel})`,
        message: `${complaint.category}: ${complaint.subject}`,
        type: 'COMPLAINT'
      });
    }
  }

  logAudit({
    actor_user_id: user.id,
    action: decision === 'APPROVED' ? 'APPROVE_COMPLAINT' : 'REJECT_COMPLAINT',
    target_type: 'COMPLAINT',
    target_id: complaint.id,
    details: `Admin ${decision} complaint #${complaint.id} ("${complaint.subject}").`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: `Complaint ${decision.toLowerCase()} successfully.`,
    complaint: enrichComplaint(complaint)
  });
}

router.patch('/:id/approval', authenticate, handleApprovalUpdate);
router.post('/:id/approval', authenticate, handleApprovalUpdate);

// PATCH & POST /api/complaints/:id/status
function handleStatusUpdate(req: AuthenticatedRequest, res: Response) {
  const user = req.user!;
  const id = Number(req.params.id);
  const { status, resolution_note } = req.body;

  if (!['PENDING', 'IN_PROGRESS', 'RESOLVED'].includes(String(status))) {
    return res.status(400).json({
      success: false,
      message: 'Status must be PENDING, IN_PROGRESS, or RESOLVED.'
    });
  }

  const complaint = dataStore.complaints.find(c => c.id === id);
  if (!complaint) {
    return res.status(404).json({ success: false, message: 'Complaint not found.' });
  }

  if (complaint.approval_status !== 'APPROVED') {
    return res.status(400).json({
      success: false,
      message: 'Complaint must be approved by Admin before updating resolution status.'
    });
  }

  if (user.role === 'ADMIN') {
    // Allowed
  } else if (user.role === 'COORDINATOR') {
    if (!hasCoordinatorPermission(user, 'can_manage_complaints')) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied: Admin has not authorized you to manage complaints.'
      });
    }
    const coordBusId = getCoordinatorAssignedBusId(user.id);
    if (complaint.bus_id && coordBusId && complaint.bus_id !== coordBusId) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Coordinators can only manage complaints for their assigned bus.'
      });
    }
  } else {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Only Admin or authorized Coordinator can update complaint status.'
    });
  }

  complaint.status = status;
  complaint.updated_at = new Date().toISOString();
  if (resolution_note !== undefined) {
    complaint.resolution_note = String(resolution_note).trim() || null;
  }
  if (status === 'RESOLVED') {
    complaint.resolved_by_user_id = user.id;
    complaint.resolved_at = new Date().toISOString();
  }

  pushNotification({
    user_id: complaint.user_id,
    bus_id: complaint.bus_id,
    title: `Complaint ${status.replace('_', ' ')}`,
    message: `Your complaint "${complaint.subject}" is now ${status}.${
      complaint.resolution_note ? ` Note: ${complaint.resolution_note}` : ''
    }`,
    type: 'COMPLAINT'
  });

  logAudit({
    actor_user_id: user.id,
    action: 'UPDATE_COMPLAINT_STATUS',
    target_type: 'COMPLAINT',
    target_id: complaint.id,
    details: `Marked complaint #${complaint.id} as ${status}.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: `Complaint status updated to ${status}.`,
    complaint: enrichComplaint(complaint)
  });
}

router.patch('/:id/status', authenticate, handleStatusUpdate);
router.post('/:id/status', authenticate, handleStatusUpdate);

export default router;

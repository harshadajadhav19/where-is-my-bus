import { Router, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { authenticate, requireRole, AuthenticatedRequest } from '../middleware/auth';
import { photoUpload, upload } from '../middleware/upload';
import { ACADEMIC_YEARS, CURRENT_ACADEMIC_YEAR, dataStore, nextId } from '../db/store';
import { calculateDistanceMeters, calculateETA, isTripLocationFresh } from '../services/geofence.service';
import { logAudit, pushNotification } from '../services/permissions.service';
import { computeStudentFees, getDirectionalStops } from '../utils/validation';

const router = Router();

function unlinkIfLocalUpload(fileUrl?: string | null) {
  if (!fileUrl || !fileUrl.startsWith('/uploads/') || fileUrl.includes('sample_receipt')) return;
  const filename = path.basename(fileUrl);
  const fullPath = path.join(__dirname, '../../uploads', filename);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => null);
  }
}

// GET /api/student/dashboard
router.get('/dashboard', authenticate, requireRole('STUDENT'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const profile = dataStore.studentProfiles.find(s => s.user_id === user.id);

  if (!profile) {
    return res.status(404).json({ success: false, message: 'Student profile not found.' });
  }

  const rawBus = profile.assigned_bus_id
    ? dataStore.buses.find(b => b.id === profile.assigned_bus_id)
    : null;
  const driverUser = rawBus?.driver_user_id
    ? dataStore.users.find(u => u.id === rawBus.driver_user_id)
    : null;
  const coordUser = rawBus?.coordinator_user_id
    ? dataStore.users.find(u => u.id === rawBus.coordinator_user_id)
    : null;
  const bus = rawBus
    ? {
        ...rawBus,
        driver_name: driverUser?.full_name || 'Unassigned',
        driver_phone: driverUser?.phone || 'N/A',
        coordinator_name: coordUser?.full_name || 'Unassigned',
        coordinator_phone: coordUser?.phone || 'N/A'
      }
    : null;
  const route = profile.assigned_route_id
    ? dataStore.routes.find(r => r.id === profile.assigned_route_id)
    : null;
  const receipts = dataStore.studentReceipts.filter(r => r.student_profile_id === profile.id);
  const feeDetails = computeStudentFees(route);
  const currentBusTrip = bus
    ? dataStore.trips.find(t => t.bus_id === bus.id && t.status === 'ACTIVE') || null
    : null;
  const direction: 'TO_COLLEGE' | 'FROM_COLLEGE' =
    currentBusTrip?.direction === 'FROM_COLLEGE'
      ? 'FROM_COLLEGE'
      : currentBusTrip?.direction === 'TO_COLLEGE'
      ? 'TO_COLLEGE'
      : profile.trip_direction === 'FROM_COLLEGE'
      ? 'FROM_COLLEGE'
      : 'TO_COLLEGE';
  const directionalRoute = route
    ? {
        ...route,
        stops: getDirectionalStops(route, direction)
      }
    : null;

  // Check active trip on assigned bus
  let activeTrip: any = null;
  let etaMinutes: number | null = null;
  let distanceToPickupKm: number | null = null;
  let trailPoints: Array<{ latitude: number; longitude: number }> = [];
  let traveledKm = 0;

  if (profile.fee_status === 'APPROVED' && bus) {
    const trip = dataStore.trips.find(t => t.bus_id === bus.id && t.status === 'ACTIVE');
    if (
      trip &&
      trip.current_lat != null &&
      trip.current_lng != null &&
      isTripLocationFresh(trip.last_updated)
    ) {
      activeTrip = {
        id: trip.id,
        bus_id: trip.bus_id,
        status: trip.status,
        direction: trip.direction || 'TO_COLLEGE',
        current_lat: trip.current_lat,
        current_lng: trip.current_lng,
        current_speed: trip.current_speed,
        last_updated: trip.last_updated,
        controller_role: trip.controller_role
      };
      traveledKm = trip.traveled_km ?? 0;
      trailPoints = dataStore.tripLocationHistory
        .filter(pt => pt.trip_id === trip.id)
        .map(pt => ({ latitude: pt.latitude, longitude: pt.longitude }));

      if (profile.pickup_lat && profile.pickup_lng) {
        const meters = calculateDistanceMeters(
          trip.current_lat,
          trip.current_lng,
          profile.pickup_lat,
          profile.pickup_lng
        );
        distanceToPickupKm = Number((meters / 1000).toFixed(2));
        etaMinutes = calculateETA(meters, trip.current_speed || 30);
      }
    }
  }

  const links = dataStore.parentStudentLinks.filter(l => l.student_user_id === user.id);
  let linkedParents = links
    .map(l => dataStore.users.find(u => u.id === l.parent_user_id))
    .filter(Boolean)
    .map(p => ({ id: p!.id, full_name: p!.full_name, email: p!.email, phone: p!.phone }));
  if (linkedParents.length === 0 && profile.parent_phone) {
    const matched = dataStore.users.find(u => u.role === 'PARENT' && u.phone === profile.parent_phone);
    if (matched) {
      linkedParents = [{ id: matched.id, full_name: matched.full_name, email: matched.email, phone: matched.phone }];
    }
  }

  return res.json({
    success: true,
    data: {
      student: {
        id: user.id,
        name: user.full_name,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone
      },
      profile,
      parentProfile: linkedParents[0] || null,
      linkedParents,
      bus,
      route: directionalRoute,
      routes: dataStore.routes.filter(r => r.is_active),
      academicYears: ACADEMIC_YEARS,
      feeDetails,
      receipts,
      activeTrip,
      trailPoints,
      traveledKm,
      etaMinutes,
      distanceToPickupKm,
      canTrackBus: profile.fee_status === 'APPROVED',
      canUploadReceipt:
        receipts.length === 0 ||
        (profile.fee_status === 'REJECTED' && Boolean(profile.can_reupload_receipt))
    }
  });
});

// PUT /api/student/route — Fixed routes are controlled by Admin only
router.put('/route', authenticate, requireRole('STUDENT'), (_req: AuthenticatedRequest, res: Response) => {
  return res.status(403).json({
    success: false,
    message: 'Fixed route configuration is controlled by Transport Admin. Students cannot modify route or stops.'
  });
});

// POST /api/student/photo — Upload or replace student photo (max 2 MB)
router.post(
  '/photo',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => {
    photoUpload.single('photo')(req, res, (err: any) => {
      if (err) {
        const msg =
          err?.code === 'LIMIT_FILE_SIZE'
            ? 'Student photo size exceeds the 2 MB maximum limit.'
            : err?.message || 'Error uploading student photo.';
        return res.status(400).json({ success: false, message: msg });
      }
      next();
    });
  },
  (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const profile = dataStore.studentProfiles.find(s => s.user_id === user.id);
    if (!profile) {
      if (req.file?.path) fs.unlink(req.file.path, () => null);
      return res.status(404).json({ success: false, message: 'Student profile not found.' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please select a valid photo (JPG, PNG, WEBP).' });
    }

    unlinkIfLocalUpload(profile.photo_url);
    profile.photo_url = `/uploads/${req.file.filename}`;
    dataStore.saveToDisk();

    return res.json({
      success: true,
      message: 'Student photo updated successfully.',
      photo_url: profile.photo_url
    });
  }
);

// DELETE /api/student/photo — Remove student photo
router.delete('/photo', authenticate, requireRole('STUDENT'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const profile = dataStore.studentProfiles.find(s => s.user_id === user.id);
  if (!profile) {
    return res.status(404).json({ success: false, message: 'Student profile not found.' });
  }
  unlinkIfLocalUpload(profile.photo_url);
  profile.photo_url = null;
  dataStore.saveToDisk();
  return res.json({ success: true, message: 'Student photo removed.' });
});

// POST /api/student/receipt and /api/student/receipts
router.post(
  ['/receipt', '/receipts'],
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => {
    upload.single('receipt')(req, res, (err: any) => {
      if (err) {
        const msg =
          err?.code === 'LIMIT_FILE_SIZE'
            ? 'Receipt file size exceeds the 2 MB maximum limit.'
            : err?.message || 'Error processing receipt upload.';
        return res.status(400).json({ success: false, message: msg });
      }
      next();
    });
  },
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const profile = dataStore.studentProfiles.find(s => s.user_id === user.id);

      if (!profile) {
        if (req.file?.path) fs.unlink(req.file.path, () => null);
        return res.status(404).json({ success: false, message: 'Student profile not found.' });
      }

      // Enforce one-time receipt upload (re-upload allowed ONLY if rejected AND explicitly reset by Admin)
      const existingIdx = dataStore.studentReceipts.findIndex(r => r.student_profile_id === profile.id);
      const existingReceipt = existingIdx !== -1 ? dataStore.studentReceipts[existingIdx] : null;
      const canReupload = Boolean(
        existingReceipt && profile.fee_status === 'REJECTED' && profile.can_reupload_receipt
      );

      if (existingReceipt && !canReupload) {
        if (req.file?.path) fs.unlink(req.file.path, () => null);
        return res.status(403).json({
          success: false,
          message:
            'Fee receipt already submitted. Duplicate uploads are not permitted unless explicitly reset by Admin after rejection.'
        });
      }

      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Please upload a valid receipt file (PDF/Image).' });
      }

      if (canReupload && existingIdx !== -1) {
        const [oldReceipt] = dataStore.studentReceipts.splice(existingIdx, 1);
        unlinkIfLocalUpload(oldReceipt.receipt_url);
      }

      const route = profile.assigned_route_id
        ? dataStore.routes.find(r => r.id === profile.assigned_route_id)
        : dataStore.routes[0];
      const feeDetails = computeStudentFees(route);
      const { term_semester } = req.body;

      const newReceipt = {
        id: nextId(dataStore.studentReceipts),
        student_profile_id: profile.id,
        receipt_url: `/uploads/${req.file.filename}`,
        receipt_original_name: req.file.originalname,
        college_fee: feeDetails.college_fee,
        bus_fee: feeDetails.bus_fee,
        amount: feeDetails.total_fee,
        term_semester: String(term_semester || profile.academic_year || CURRENT_ACADEMIC_YEAR).trim(),
        status: 'PENDING' as const,
        reviewed_by_admin_id: null,
        rejection_reason: null,
        reviewed_at: null,
        created_at: new Date().toISOString()
      };

      dataStore.studentReceipts.unshift(newReceipt);
      profile.fee_status = 'PENDING';
      profile.rejection_reason = null;
      profile.can_reupload_receipt = false;

      // Add notification for admins
      for (const admin of dataStore.users.filter(u => u.role === 'ADMIN' && u.is_active)) {
        pushNotification({
          user_id: admin.id,
          bus_id: profile.assigned_bus_id,
          title: 'New Student Fee Receipt',
          message: `${user.full_name} submitted a fee receipt (₹${feeDetails.total_fee.toLocaleString()}) for review.`,
          type: 'FEE_STATUS'
        });
      }

      logAudit({
        actor_user_id: user.id,
        action: 'UPLOAD_FEE_RECEIPT',
        target_type: 'STUDENT_RECEIPT',
        target_id: newReceipt.id,
        details: `${user.full_name} uploaded receipt #${newReceipt.id} (Total ₹${feeDetails.total_fee}).`,
        ip_address: req.ip
      });

      dataStore.saveToDisk();

      return res.status(201).json({
        success: true,
        message: 'Receipt submitted successfully and pending Admin review.',
        receipt: newReceipt
      });
    } catch (error: any) {
      if (req.file?.path) fs.unlink(req.file.path, () => null);
      return res.status(500).json({ success: false, message: error.message });
    }
  }
);

// DELETE /api/student/receipt — Locked: only Admin can reset a rejected receipt
router.delete(['/receipt', '/receipts', '/receipts/:id'], authenticate, requireRole('STUDENT'), (_req: AuthenticatedRequest, res: Response) => {
  return res.status(403).json({
    success: false,
    message: 'Submitted fee receipts cannot be deleted. Contact Transport Admin if your receipt was rejected.'
  });
});

export default router;

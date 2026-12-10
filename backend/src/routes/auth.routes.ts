import { Router, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import {
  ACADEMIC_YEARS,
  CURRENT_ACADEMIC_YEAR,
  dataStore,
  nextId,
  UserEntity
} from '../db/store';
import { generateToken, authenticate, AuthenticatedRequest } from '../middleware/auth';
import { upload } from '../middleware/upload';
import { computeStudentFees, getDirectionalStops, isValidEmail, isValidPhone } from '../utils/validation';
import {
  pushNotification,
  syncParentPhoneAcrossStudents,
  syncParentStudentLinksForStudent
} from '../services/permissions.service';

const router = Router();

const PUBLIC_REGISTER_ROLES = ['STUDENT', 'PARENT', 'STAFF'] as const;
const RESTRICTED_ROLES = ['ADMIN', 'COORDINATOR', 'DRIVER'] as const;

function cleanupUploadedFile(file?: Express.Multer.File) {
  if (file?.path && fs.existsSync(file.path)) {
    fs.unlink(file.path, () => null);
  }
}

function cleanupUploadedFiles(req: any) {
  cleanupUploadedFile(req.file);
  if (req.files) {
    Object.values(req.files).forEach((arr: any) => {
      if (Array.isArray(arr)) {
        arr.forEach(f => cleanupUploadedFile(f));
      }
    });
  }
}

function optionalRegisterUploads(req: any, res: Response, next: NextFunction) {
  if (req.is('multipart/form-data')) {
    upload.fields([
      { name: 'photo', maxCount: 1 },
      { name: 'receipt', maxCount: 1 }
    ])(req, res, (err: any) => {
      if (err) {
        const msg =
          err?.code === 'LIMIT_FILE_SIZE'
            ? 'Uploaded file size exceeds the 2 MB maximum limit.'
            : err?.message || 'Error processing file upload.';
        return res.status(400).json({ success: false, message: msg });
      }
      next();
    });
  } else {
    next();
  }
}

// POST /api/auth/register
router.post('/register', optionalRegisterUploads, async (req: any, res: Response) => {
  try {
    const { role, full_name, email, phone, password, ...extra } = req.body;
    const photoFile: Express.Multer.File | undefined = req.files?.photo?.[0] || req.file;
    const receiptFile: Express.Multer.File | undefined = req.files?.receipt?.[0];

    if (!role || !full_name || !email || !phone || !password) {
      cleanupUploadedFiles(req);
      return res.status(400).json({ success: false, message: 'All basic registration fields are required.' });
    }

    const cleanRole = String(role).trim().toUpperCase() as UserEntity['role'];
    if ((RESTRICTED_ROLES as readonly string[]).includes(cleanRole)) {
      cleanupUploadedFiles(req);
      return res.status(403).json({
        success: false,
        message: 'Driver, Coordinator, and Admin accounts can only be created by the Transport Admin.'
      });
    }
    if (!(PUBLIC_REGISTER_ROLES as readonly string[]).includes(cleanRole)) {
      cleanupUploadedFiles(req);
      return res.status(400).json({ success: false, message: 'Invalid account role selected.' });
    }

    const cleanName = String(full_name).trim();
    if (cleanName.length < 2) {
      cleanupUploadedFiles(req);
      return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      cleanupUploadedFiles(req);
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }

    const cleanPhone = String(phone).trim();
    if (!isValidPhone(cleanPhone)) {
      cleanupUploadedFiles(req);
      return res.status(400).json({
        success: false,
        message: 'Mobile number must be exactly 10 digits.'
      });
    }

    if (!String(password).trim() || String(password).length > 6) {
      cleanupUploadedFiles(req);
      return res.status(400).json({ success: false, message: 'Password must be maximum 6 characters.' });
    }

    // Role-specific pre-validation before creating user
    let resolvedBusId: number | null = null;
    let resolvedRouteId: number | null = null;
    let resolvedCity = '';
    let resolvedPickupPoint = '';
    let resolvedPickupLat = 16.7088;
    let resolvedPickupLng = 74.2541;
    let resolvedDropLocation = '';
    let resolvedDropLat = 16.7431;
    let resolvedDropLng = 74.3704;
    let resolvedTripDirection: 'TO_COLLEGE' | 'FROM_COLLEGE' = 'TO_COLLEGE';
    let resolvedAcademicYear = CURRENT_ACADEMIC_YEAR;
    let cleanParentPhone = '';

    if (cleanRole === 'PARENT') {
      const reqChildName = String(extra.child_name || '').trim();
      const reqChildPhone = String(extra.child_phone || '').trim();
      if (!reqChildName || reqChildName.length < 2) {
        cleanupUploadedFiles(req);
        return res.status(400).json({
          success: false,
          message: 'Child full name is required for Parent registration.'
        });
      }
      if (!isValidPhone(reqChildPhone)) {
        cleanupUploadedFiles(req);
        return res.status(400).json({
          success: false,
          message: 'Child mobile number must be exactly 10 digits.'
        });
      }
      const matchedChild = dataStore.users.find(
        u => u.role === 'STUDENT' && u.phone === reqChildPhone
      );
      if (!matchedChild) {
        cleanupUploadedFiles(req);
        return res.status(404).json({
          success: false,
          message: 'No registered student found with this child mobile number. Please ensure your child is registered first.'
        });
      }
    }

    if (cleanRole === 'STUDENT' || cleanRole === 'STAFF') {
      const requestedCity = String(extra.city || '').trim();
      const requestedPickup = String(extra.pickup_point || '').trim();
      const requestedRouteId = Number(extra.assigned_route_id);
      const requestedBusId = extra.assigned_bus_id ? Number(extra.assigned_bus_id) : null;

      // Resolve route either by explicit assigned_route_id, city + pickup_point mapping, or bus.route_id
      const route =
        (requestedRouteId
          ? dataStore.routes.find(r => r.id === requestedRouteId && r.is_active)
          : null) ||
        (requestedCity && requestedPickup
          ? dataStore.routes.find(
              r =>
                r.is_active &&
                String(r.city || '').trim().toLowerCase() === requestedCity.toLowerCase() &&
                (r.stops || []).some(s => s.stop_name === requestedPickup)
            )
          : null) ||
        (requestedBusId
          ? (() => {
              const b = dataStore.buses.find(busItem => busItem.id === requestedBusId && busItem.is_active);
              return b?.route_id ? dataStore.routes.find(r => r.id === b.route_id && r.is_active) : null;
            })()
          : null);

      if (!route) {
        cleanupUploadedFiles(req);
        return res.status(400).json({ success: false, message: 'Please select a valid city and pick-up point.' });
      }
      if (
        requestedCity &&
        route.city &&
        route.city.trim().toLowerCase() !== requestedCity.toLowerCase()
      ) {
        cleanupUploadedFiles(req);
        return res.status(400).json({
          success: false,
          message: 'Selected pick-up point does not belong to the selected city.'
        });
      }
      resolvedRouteId = route.id;
      resolvedCity = requestedCity || route.city || '';

      const routeActiveBuses = dataStore.buses.filter(b => b.is_active && b.route_id === route.id);
      if (requestedBusId) {
        const requestedBus = dataStore.buses.find(b => b.id === requestedBusId);
        if (!requestedBus || !requestedBus.is_active || requestedBus.route_id !== route.id) {
          cleanupUploadedFiles(req);
          return res.status(400).json({
            success: false,
            message: 'Selected bus does not belong to the selected route.'
          });
        }
        resolvedBusId = requestedBus.id;
      } else if (routeActiveBuses.length > 0) {
        resolvedBusId = routeActiveBuses[0].id;
      } else {
        cleanupUploadedFiles(req);
        return res.status(400).json({
          success: false,
          message: 'No bus available for this route.'
        });
      }
    }

    if (cleanRole !== 'PARENT' && cleanRole !== 'ADMIN') {
      const route =
        (resolvedRouteId ? dataStore.routes.find(r => r.id === resolvedRouteId) : null) ||
        dataStore.routes[0];
      if (!resolvedRouteId && route) {
        resolvedRouteId = route.id;
      }

      if (cleanRole === 'STUDENT') {
        if (!receiptFile) {
          cleanupUploadedFiles(req);
          return res.status(400).json({
            success: false,
            message: 'Fee receipt upload is compulsory during student registration.'
          });
        }

        const yearVal = String(extra.academic_year || CURRENT_ACADEMIC_YEAR).trim();
        if (!ACADEMIC_YEARS.includes(yearVal)) {
          cleanupUploadedFiles(req);
          return res.status(400).json({ success: false, message: 'Please select a valid academic year.' });
        }
        resolvedAcademicYear = yearVal;

        cleanParentPhone = String(extra.parent_phone || '').trim();
        if (!isValidPhone(cleanParentPhone)) {
          cleanupUploadedFiles(req);
          return res.status(400).json({
            success: false,
            message: 'Parent/Guardian mobile number must be exactly 10 digits.'
          });
        }

        resolvedTripDirection = 'TO_COLLEGE';
        const dirStops = getDirectionalStops(route, resolvedTripDirection);

        const reqPickup = String(extra.pickup_point || '').trim();
        const pickupStop = dirStops.find(s => s.stop_name === reqPickup);
        const fixedDropName =
          route.primary_drop_point ||
          route.end_point ||
          dirStops[dirStops.length - 1]?.stop_name ||
          'SGI Main Campus Atigre';
        const dropStop =
          dirStops.find(s => s.stop_name === fixedDropName) || dirStops[dirStops.length - 1];

        if (!pickupStop) {
          cleanupUploadedFiles(req);
          return res.status(400).json({
            success: false,
            message: 'Please select a valid predefined pickup stop from the chosen route.'
          });
        }

        resolvedPickupPoint = pickupStop.stop_name;
        resolvedPickupLat = pickupStop.latitude;
        resolvedPickupLng = pickupStop.longitude;
        resolvedDropLocation = fixedDropName;
        resolvedDropLat = dropStop?.latitude ?? 16.7431;
        resolvedDropLng = dropStop?.longitude ?? 74.3704;
      } else if (cleanRole === 'STAFF') {
        if (!dataStore.systemSettings.staff_fee_payment_enabled) {
          cleanupUploadedFiles(req);
          return res.status(403).json({
            success: false,
            message: 'Staff registration cannot proceed because the Fee Payment setting is currently turned OFF by Admin.'
          });
        }
        const consent =
          extra.salary_deduction_consent === true || extra.salary_deduction_consent === 'true';
        if (dataStore.systemSettings.staff_salary_deduction_enabled && !consent) {
          cleanupUploadedFiles(req);
          return res.status(400).json({
            success: false,
            message: 'Salary deduction payment consent is required during Staff registration.'
          });
        }

        const dirStops = getDirectionalStops(route, 'TO_COLLEGE');
        const reqPickup = String(extra.pickup_point || '').trim();
        const pickupStop = dirStops.find(s => s.stop_name === reqPickup);
        const fixedDropName = route.primary_drop_point || route.end_point || dirStops[dirStops.length - 1]?.stop_name;
        const dropStop =
          dirStops.find(s => s.stop_name === fixedDropName) || dirStops[dirStops.length - 1];

        if (!pickupStop) {
          cleanupUploadedFiles(req);
          return res.status(400).json({
            success: false,
            message: 'Please select a valid predefined pickup stop from the chosen route.'
          });
        }

        resolvedPickupPoint = pickupStop.stop_name;
        resolvedPickupLat = pickupStop.latitude;
        resolvedPickupLng = pickupStop.longitude;
        resolvedDropLocation = dropStop?.stop_name || fixedDropName || 'SGI Main Campus Gate (Atigre)';
        resolvedDropLat = dropStop?.latitude || 16.7431;
        resolvedDropLng = dropStop?.longitude || 74.3704;
      }
    }

    const existingUser = dataStore.users.find(
      u => u.email.toLowerCase() === cleanEmail || u.phone === cleanPhone
    );
    if (existingUser) {
      cleanupUploadedFiles(req);
      return res.status(409).json({
        success: false,
        message:
          existingUser.email.toLowerCase() === cleanEmail
            ? 'Email address is already registered.'
            : 'Phone number is already registered.'
      });
    }

    const password_hash = await bcrypt.hash(String(password), 10);
    const newId = nextId(dataStore.users);
    const newUser: UserEntity = {
      id: newId,
      role: cleanRole,
      full_name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      password_hash,
      is_active: true,
      created_at: new Date().toISOString()
    };
    dataStore.users.push(newUser);

    if (cleanRole === 'STUDENT') {
      const studentProfileId = nextId(dataStore.studentProfiles);
      dataStore.studentProfiles.push({
        id: studentProfileId,
        user_id: newId,
        academic_year: resolvedAcademicYear,
        city: resolvedCity,
        photo_url: photoFile ? `/uploads/${photoFile.filename}` : null,
        trip_direction: resolvedTripDirection,
        pickup_point: resolvedPickupPoint,
        pickup_lat: resolvedPickupLat,
        pickup_lng: resolvedPickupLng,
        drop_location: resolvedDropLocation,
        drop_lat: resolvedDropLat,
        drop_lng: resolvedDropLng,
        assigned_bus_id: resolvedBusId,
        assigned_route_id: resolvedRouteId,
        parent_phone: cleanParentPhone,
        fee_status: 'PENDING',
        rejection_reason: null
      });
      syncParentStudentLinksForStudent(newId, cleanParentPhone);

      if (receiptFile) {
        const assignedRoute = resolvedRouteId
          ? dataStore.routes.find(r => r.id === resolvedRouteId)
          : dataStore.routes[0];
        const fees = computeStudentFees(assignedRoute);
        dataStore.studentReceipts.unshift({
          id: nextId(dataStore.studentReceipts),
          student_profile_id: studentProfileId,
          receipt_url: `/uploads/${receiptFile.filename}`,
          receipt_original_name: receiptFile.originalname,
          college_fee: fees.college_fee,
          bus_fee: fees.bus_fee,
          amount: fees.total_fee,
          term_semester: `Annual ${resolvedAcademicYear}`,
          status: 'PENDING',
          reviewed_by_admin_id: null,
          rejection_reason: null,
          reviewed_at: null,
          created_at: new Date().toISOString()
        });

        for (const admin of dataStore.users.filter(u => u.role === 'ADMIN' && u.is_active)) {
          pushNotification({
            user_id: admin.id,
            bus_id: resolvedBusId,
            title: 'New Student Fee Receipt',
            message: `${cleanName} uploaded a fee receipt (₹${fees.total_fee.toLocaleString()}) during registration.`,
            type: 'FEE_STATUS'
          });
        }
      }
    } else if (cleanRole === 'STAFF') {
      dataStore.staffProfiles.push({
        id: nextId(dataStore.staffProfiles),
        user_id: newId,
        city: resolvedCity,
        pickup_point: resolvedPickupPoint,
        pickup_lat: resolvedPickupLat,
        pickup_lng: resolvedPickupLng,
        drop_location: resolvedDropLocation,
        drop_lat: resolvedDropLat,
        drop_lng: resolvedDropLng,
        assigned_bus_id: resolvedBusId,
        assigned_route_id: resolvedRouteId,
        transport_status: 'PENDING',
        salary_deduction_consent: extra.salary_deduction_consent !== false && extra.salary_deduction_consent !== 'false'
      });
    } else if (cleanRole === 'PARENT') {
      dataStore.parentProfiles.push({
        id: nextId(dataStore.parentProfiles),
        user_id: newId,
        created_at: new Date().toISOString()
      });
      const reqChildPhone = String(extra.child_phone || '').trim();
      const matchedChildUser = reqChildPhone
        ? dataStore.users.find(u => u.role === 'STUDENT' && u.phone === reqChildPhone)
        : null;
      if (matchedChildUser) {
        dataStore.parentStudentLinks.push({
          id: nextId(dataStore.parentStudentLinks),
          parent_user_id: newId,
          student_user_id: matchedChildUser.id
        });
      }
      const matchingStudents = dataStore.studentProfiles.filter(
        s =>
          (s.parent_phone && s.parent_phone === cleanPhone) ||
          (matchedChildUser && s.user_id === matchedChildUser.id)
      );
      for (const st of matchingStudents) {
        if (!dataStore.parentStudentLinks.some(l => l.parent_user_id === newId && l.student_user_id === st.user_id)) {
          dataStore.parentStudentLinks.push({
            id: nextId(dataStore.parentStudentLinks),
            parent_user_id: newId,
            student_user_id: st.user_id
          });
        }
      }
    } else if (cleanRole === 'DRIVER') {
      // Drivers cannot select or assign their own bus; Admin assigns bus access
      dataStore.driverProfiles.push({
        id: nextId(dataStore.driverProfiles),
        user_id: newId,
        assigned_bus_id: null,
        assigned_route_id: null,
        license_number: String(extra.license_number || 'N/A').trim()
      });
    } else if (cleanRole === 'COORDINATOR') {
      // Coordinators cannot select or assign their own bus; Admin assigns bus access
      dataStore.coordinatorProfiles.push({
        id: nextId(dataStore.coordinatorProfiles),
        user_id: newId,
        assigned_bus_id: null,
        assigned_route_id: null,
        department: String(extra.department || 'Transport Operations').trim()
      });
    }
    // ADMIN role requires only the UserEntity record

    dataStore.saveToDisk();

    const token = generateToken(newUser);
    return res.status(201).json({
      success: true,
      message: 'Account registered successfully.',
      token,
      user: {
        id: newUser.id,
        role: newUser.role,
        full_name: newUser.full_name,
        email: newUser.email,
        phone: newUser.phone
      }
    });
  } catch (error: any) {
    cleanupUploadedFiles(req);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res: Response) => {
  try {
    const { identifier, email, phone, password, role } = req.body;
    const loginKey = String(identifier || email || phone || '').trim().toLowerCase();

    if (!loginKey || !password) {
      return res.status(400).json({ success: false, message: 'Email/Phone and password are required.' });
    }

    const isNumericOnly = /^\d+$/.test(loginKey);
    if (isNumericOnly) {
      if (!isValidPhone(loginKey)) {
        return res.status(400).json({
          success: false,
          message: 'Mobile number must be exactly 10 digits.'
        });
      }
    } else if (!isValidEmail(loginKey)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address or 10-digit mobile number.'
      });
    }

    const user = dataStore.users.find(
      u => (u.email.toLowerCase() === loginKey || u.phone === loginKey) && u.is_active
    );

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials or inactive account.' });
    }

    if (role && user.role !== role) {
      return res.status(401).json({
        success: false,
        message: `Account is registered as ${user.role}, not ${role}. Please select the correct module.`
      });
    }

    const isMatch = await bcrypt.compare(String(password), user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid password.' });
    }

    const token = generateToken(user);

    let profileData: any = null;
    if (user.role === 'STUDENT') {
      profileData = dataStore.studentProfiles.find(s => s.user_id === user.id);
      if (!profileData || profileData.fee_status !== 'APPROVED') {
        return res.status(403).json({
          success: false,
          message:
            profileData?.fee_status === 'REJECTED'
              ? `Login blocked: Your student registration was rejected (${profileData.rejection_reason || 'Invalid receipt'}). Contact Transport Admin.`
              : 'Login blocked: Your student registration is pending Admin approval. You can log in once Admin approves it.'
        });
      }
    } else if (user.role === 'STAFF') {
      profileData = dataStore.staffProfiles.find(s => s.user_id === user.id);
      if (!profileData || profileData.transport_status !== 'APPROVED') {
        return res.status(403).json({
          success: false,
          message:
            profileData?.transport_status === 'REJECTED'
              ? 'Login blocked: Your staff registration was rejected by Transport Admin.'
              : 'Login blocked: Your staff registration is pending Admin approval. You can log in once Admin approves it.'
        });
      }
    } else if (user.role === 'DRIVER') {
      profileData = dataStore.driverProfiles.find(d => d.user_id === user.id);
    } else if (user.role === 'COORDINATOR') {
      profileData = dataStore.coordinatorProfiles.find(c => c.user_id === user.id);
    }

    return res.json({
      success: true,
      message: 'Login successful.',
      token,
      user: {
        id: user.id,
        role: user.role,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone
      },
      profile: profileData
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/auth/me and /api/auth/profile
function buildUserProfilePayload(user: UserEntity) {
  let profileData: any = null;
  let linkedParents: any[] = [];
  let linkedChildren: any[] = [];

  if (user.role === 'STUDENT') {
    profileData = dataStore.studentProfiles.find(s => s.user_id === user.id) || null;
    const links = dataStore.parentStudentLinks.filter(l => l.student_user_id === user.id);
    linkedParents = links
      .map(l => dataStore.users.find(u => u.id === l.parent_user_id))
      .filter(Boolean)
      .map(p => ({ id: p!.id, full_name: p!.full_name, email: p!.email, phone: p!.phone }));
    if (linkedParents.length === 0 && profileData?.parent_phone) {
      const matched = dataStore.users.find(
        u => u.role === 'PARENT' && u.phone === profileData.parent_phone
      );
      if (matched) {
        linkedParents.push({
          id: matched.id,
          full_name: matched.full_name,
          email: matched.email,
          phone: matched.phone
        });
      }
    }
  } else if (user.role === 'STAFF') {
    profileData = dataStore.staffProfiles.find(s => s.user_id === user.id) || null;
  } else if (user.role === 'DRIVER') {
    profileData = dataStore.driverProfiles.find(d => d.user_id === user.id) || null;
  } else if (user.role === 'COORDINATOR') {
    profileData = dataStore.coordinatorProfiles.find(c => c.user_id === user.id) || null;
  } else if (user.role === 'PARENT') {
    profileData = dataStore.parentProfiles.find(p => p.user_id === user.id) || null;
    const links = dataStore.parentStudentLinks.filter(l => l.parent_user_id === user.id);
    linkedChildren = links
      .map(l => {
        const stu = dataStore.users.find(u => u.id === l.student_user_id);
        const sp = dataStore.studentProfiles.find(s => s.user_id === l.student_user_id);
        const bus = sp?.assigned_bus_id
          ? dataStore.buses.find(b => b.id === sp.assigned_bus_id)
          : null;
        return stu
          ? {
              id: stu.id,
              full_name: stu.full_name,
              phone: stu.phone,
              pickup_point: sp?.pickup_point || '',
              bus_number: bus?.bus_number || 'Unassigned',
              fee_status: sp?.fee_status || 'PENDING'
            }
          : null;
      })
      .filter(Boolean);
  }

  return {
    user: {
      id: user.id,
      role: user.role,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone
    },
    profile: profileData,
    linkedParents,
    linkedChildren
  };
}

router.get(['/me', '/profile'], authenticate, (req: AuthenticatedRequest, res: Response) => {
  const payload = buildUserProfilePayload(req.user!);
  return res.json({ success: true, ...payload });
});

// PUT /api/auth/profile
router.put('/profile', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const { full_name, phone, pickup_point, drop_location, parent_phone, license_number, department } =
      req.body;

    if (full_name && String(full_name).trim()) {
      user.full_name = String(full_name).trim();
    }

    if (phone !== undefined && String(phone).trim()) {
      const cleanPhone = String(phone).trim();
      if (!isValidPhone(cleanPhone)) {
        return res.status(400).json({ success: false, message: 'Mobile number must be exactly 10 digits.' });
      }
      const duplicate = dataStore.users.find(u => u.id !== user.id && u.phone === cleanPhone);
      if (duplicate) {
        return res.status(409).json({ success: false, message: 'Phone number already in use.' });
      }
      user.phone = cleanPhone;
      if (user.role === 'PARENT') {
        syncParentPhoneAcrossStudents(user.id, cleanPhone);
      }
    }

    if (user.role === 'STUDENT') {
      const sp = dataStore.studentProfiles.find(s => s.user_id === user.id);
      if (sp) {
        if (pickup_point && String(pickup_point).trim()) sp.pickup_point = String(pickup_point).trim();
        if (drop_location && String(drop_location).trim()) sp.drop_location = String(drop_location).trim();
        if (parent_phone !== undefined) {
          const cleanParentPhone = String(parent_phone).trim();
          if (cleanParentPhone && !isValidPhone(cleanParentPhone)) {
            return res.status(400).json({
              success: false,
              message: 'Parent/Guardian mobile number must be exactly 10 digits.'
            });
          }
          sp.parent_phone = cleanParentPhone;
          syncParentStudentLinksForStudent(user.id, cleanParentPhone);
        }
      }
    } else if (user.role === 'STAFF') {
      const st = dataStore.staffProfiles.find(s => s.user_id === user.id);
      if (st) {
        if (pickup_point && String(pickup_point).trim()) st.pickup_point = String(pickup_point).trim();
        if (drop_location && String(drop_location).trim()) st.drop_location = String(drop_location).trim();
      }
    } else if (user.role === 'DRIVER') {
      const dp = dataStore.driverProfiles.find(d => d.user_id === user.id);
      if (dp && license_number && String(license_number).trim()) {
        dp.license_number = String(license_number).trim();
      }
    } else if (user.role === 'COORDINATOR') {
      const cp = dataStore.coordinatorProfiles.find(c => c.user_id === user.id);
      if (cp && department && String(department).trim()) {
        cp.department = String(department).trim();
      }
    }

    dataStore.saveToDisk();
    return res.json({
      success: true,
      message: 'Profile updated successfully.',
      ...buildUserProfilePayload(user)
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/auth/logout
router.post('/logout', authenticate, (_req: AuthenticatedRequest, res: Response) => {
  return res.json({ success: true, message: 'Logged out successfully.' });
});

export default router;

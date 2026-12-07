import express, { Request, Response } from 'express';
import cors from 'cors';
import path from 'path';
import dotenv from 'dotenv';
import { initDb } from './db/connection';

import authRoutes from './routes/auth.routes';
import studentRoutes from './routes/student.routes';
import staffRoutes from './routes/staff.routes';
import parentRoutes from './routes/parent.routes';
import coordinatorRoutes from './routes/coordinator.routes';
import driverRoutes from './routes/driver.routes';
import tripsRoutes from './routes/trips.routes';
import adminRoutes from './routes/admin.routes';
import busesRoutes from './routes/buses.routes';
import notificationsRoutes from './routes/notifications.routes';
import lostFoundRoutes from './routes/lostFound.routes';
import breakdownRoutes from './routes/breakdown.routes';
import complaintsRoutes from './routes/complaints.routes';
import announcementsRoutes from './routes/announcements.routes';
import emergencyRoutes from './routes/emergency.routes';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5001;

// Middleware
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static uploads directory for fee receipts and lost & found photos
const uploadsPath = path.join(__dirname, '../uploads');
app.use('/uploads', express.static(uploadsPath));

// Health check endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ONLINE',
    project: 'Where Is My Bus? - Smart College Bus Tracking System',
    institution: 'Sanjay Ghodawat Institute',
    version: '1.0.0-MVP',
    timestamp: new Date().toISOString()
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/parent', parentRoutes);
app.use('/api/coordinator', coordinatorRoutes);
app.use('/api/driver/breakdown', breakdownRoutes);
app.use('/api/driver', driverRoutes);
app.use('/api/trips', tripsRoutes);
app.use('/api/trip', tripsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/buses', busesRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/lost-found', lostFoundRoutes);
app.use('/api/breakdown', breakdownRoutes);
app.use('/api/complaints', complaintsRoutes);
app.use('/api/announcements', announcementsRoutes);
app.use('/api/emergency', emergencyRoutes);

// 404 Route handler
app.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, message: 'API Endpoint Not Found.' });
});

// Error handling middleware
app.use((err: any, _req: Request, res: Response, _next: any) => {
  console.error('Server error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error'
  });
});

// Start Server (bind 0.0.0.0 so emulators and LAN phones can connect)
app.listen(Number(PORT), '0.0.0.0', async () => {
  console.log(`=======================================================`);
  console.log(`🚌 WHERE IS MY BUS? BACKEND SERVER`);
  console.log(`🏫 Sanjay Ghodawat Institute (SGI)`);
  console.log(`📡 Server listening on http://localhost:${PORT}`);
  console.log(`📄 Health check: http://localhost:${PORT}/api/health`);
  console.log(`=======================================================`);

  // Attempt database connection
  await initDb();
});

export default app;

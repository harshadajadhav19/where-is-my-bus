# WHERE IS MY BUS? 🚌
## AI-Based Smart College Bus Tracking & Management System
**Institutional Client: Sanjay Ghodawat Institute (SGI), Kolhapur**

A complete, production-grade, cross-platform mobile application and backend ecosystem for college bus tracking, student fee verification, staff transport management, driver-shared real-time GPS broadcasting, and geofence-based approaching stop notifications.

---

## 🎨 Theme & Brand Identity
- **Primary Red:** `#C62828` (SGI Signature Red)
- **Secondary Red:** `#E53935` (Accent Crimson)
- **Background:** `#FFFFFF` (Clean Institutional White)
- **Primary Text:** `#212121`
- **Design Guidelines:** Clean borders, high contrast, readable typography, status indicators (`APPROVED`, `PENDING`, `REJECTED`, `ACTIVE`, `COMPLETED`).

---

## 🏗️ Architecture & Technology Stack

### 1. Mobile Application
- **Framework:** React Native + TypeScript
- **Design:** Modern Red & White responsive interface for Android and iOS
- **Live Tracking:** Interactive Route & GPS Map with real-time speed, dynamic ETA, and pickup point highlighting
- **Location:** Driver & Coordinator device-based GPS collection and live coordinate streaming
- **State & Storage:** Local high-availability simulation and REST API synchronization

### 2. Backend API
- **Framework:** Node.js + Express.js + TypeScript
- **Authentication:** JWT tokens with bcrypt password hashing
- **Access Control:** Server-side RBAC (Role-Based Access Control)
- **File Uploads:** Multer with secure storage for Student Bus Fee Receipts and Lost & Found photos
- **Geofence Engine:** Haversine distance calculator with approaching alerts (< 750m) and duplicate suppression
- **Database Engine:** Dual-mode architecture supporting **MySQL 8.0+** with connection pooling + zero-config high-availability fallback store

### 3. Database
- **RDBMS:** MySQL
- **Schema File:** `backend/src/db/schema.sql` (20 normalized tables)
- **Seed Script:** `backend/src/db/seed.sql` & `backend/src/db/seedRunner.ts`

---

## 👥 The Six User Roles & Workflows

| Role | Primary Functions | Permissions & Restrictions |
| :--- | :--- | :--- |
| **1. Student** | View assigned bus/route, live GPS tracking, dynamic ETA to pickup stop, upload bus fee receipt photo/PDF, view fee status, alerts, lost & found. | **Restricted:** Live tracking is locked until Admin approves fee receipt. Cannot edit bus assignments or view other buses. |
| **2. Staff** | View assigned bus, live tracking, route stops, salary deduction transport status, lost & found. | **Special:** **No fee receipt upload required** (salary deducted automatically). Cannot edit assignments. |
| **3. Parent** | View linked child's bus location, dynamic ETA to child's stop, approaching notifications, emergency contact driver/coordinator. | **Strictly Linked:** Can only view their own verified children. Cannot approve fees or manage trips. |
| **4. Driver** | Allocated bus details, Start Trip / End Trip buttons, phone GPS broadcasting, report breakdowns with GPS location. | **Authorized Broadcast:** Only authorized driver can broadcast GPS for the allocated bus. |
| **5. Bus Coordinator** | Assigned bus/route, read-only approved student roster (with parent emergency contacts), substitute trip control. | **Strictly Read-Only Student List:** Cannot edit/delete students. Can only start trip if Admin explicitly grants permission. |
| **6. Admin** | Executive dashboard, student fee receipt approval/rejection with reason, staff approvals, bus fleet & route manager, trip permissions, breakdown incidents, audit logs. | **Full Control:** Sole authority to grant substitute trip control, approve receipts, and manage accounts. |

---

## 🚀 Quick Start & Running Instructions

### Prerequisites
- Node.js >= 20.x
- Java OpenJDK 17
- Android SDK (for physical device / emulator) or Xcode (for macOS iOS)
- MySQL 8.0+ (Optional: app runs with built-in seed store if MySQL is not started!)

---

### Step 1: Start the Backend Server

```bash
# Navigate to the backend directory
cd backend

# Install dependencies
npm install

# Build TypeScript
npm run build

# Start the server (runs on http://localhost:5000)
npm start
# OR for live development:
npm run dev
```

#### Database Migration & Seeding (MySQL)
If your MySQL server is running (e.g., via XAMPP, Docker, or native Windows service):
1. Create or verify `.env` in `backend/`:
   ```env
   PORT=5000
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=
   DB_NAME=where_is_my_bus_db
   JWT_SECRET=sgi_bus_jwt_secret_key_2026_super_secure
   ```
2. Initialize MySQL schema and seed data:
   ```bash
   npm run db:init
   ```

---

### Step 2: Start the Mobile Application

Open a new terminal window in the root directory:

```bash
# Start Metro bundler
npm start

# Run on Android
npm run android

# Run on iOS (macOS only)
npm run ios
```

---

## 🔑 Pre-Configured Test Accounts

All accounts use password: `Password@123`

| Role | Email / Identifier | Purpose |
| :--- | :--- | :--- |
| **Admin** | `admin@sgi.edu.in` | Transport Head: Approve receipts, grant substitute trip duty |
| **Driver** | `driver@sgi.edu.in` | Bus 01 Driver: Start trip, broadcast live GPS, report breakdowns |
| **Coordinator**| `coordinator@sgi.edu.in` | Faculty Coordinator: Read-only student roll, substitute trip |
| **Student** | `student@sgi.edu.in` | Aditya Jadhav: Live tracking, pickup ETA, fee receipt |
| **Parent** | `parent@sgi.edu.in` | Ramesh Jadhav: Track linked child Aditya's commute |
| **Staff** | `staff@sgi.edu.in` | Prof. Anjali Deshmukh: Salary deduction transport portal |

*Tip: On the mobile login screen, simply tap any of the 6 role cards to instantly fill credentials.*

---

## 🧪 Role-by-Role Manual Verification Checklist

1. **Student Workflow:**
   - [x] Login as `student@sgi.edu.in`.
   - [x] Check fee status (`APPROVED` enables live map; test uploading new receipt to transition to `PENDING`).
   - [x] Inspect interactive map with route stops and Kawala Naka pickup pin.
   - [x] Open Notification Center (view approaching stop alert).
   - [x] Open Lost & Found (submit lost bottle item).

2. **Staff Workflow:**
   - [x] Login as `staff@sgi.edu.in`.
   - [x] Verify **no fee receipt field exists**; transport is approved via salary deduction.
   - [x] View assigned stop (Shiroli Naka) and live tracking map.

3. **Parent Workflow:**
   - [x] Login as `parent@sgi.edu.in`.
   - [x] Verify linked child "Aditya R. Jadhav" details.
   - [x] Track child's bus in real time and test one-touch driver/coordinator call.

4. **Driver Workflow:**
   - [x] Login as `driver@sgi.edu.in`.
   - [x] Start Trip: live GPS coordinates begin broadcasting.
   - [x] View telemetry box (Latitude, Longitude, Speed 36 km/h, Accuracy).
   - [x] Tap "Report Breakdown / Incident": submit emergency report.
   - [x] End Trip: safely conclude journey at SGI Campus.

5. **Bus Coordinator Workflow:**
   - [x] Login as `coordinator@sgi.edu.in`.
   - [x] View approved student roster (names, student phone, parent phone, pickup stop).
   - [x] Verify list is strictly **read-only** (cannot edit or delete).
   - [x] Test "Substitute Trip Control": verify button reflects Admin permission status.

6. **Admin Workflow:**
   - [x] Login as `admin@sgi.edu.in`.
   - [x] View metric cards (Students, Staff, Parents, Drivers, Coordinators, Buses, Active Trips).
   - [x] Fee Receipts tab: review submitted receipts, test Approve and Reject with custom reason.
   - [x] Trip Permissions tab: toggle Coordinator substitute duty switch.
   - [x] Breakdowns tab: view emergency reports sent from drivers.
   - [x] Audit Trail: inspect immutable logs of administrative decisions.

---

## 🗺️ Google Maps & Real Device GPS Configuration

### 1. Visual Map Mode (Current Default)
The application includes a responsive visual map view that works out-of-the-box without requiring API billing or third-party keys.

### 2. Enabling Production Google Maps
To bind Google Maps:
1. Generate an API Key from Google Cloud Console with Maps SDK for Android & iOS enabled.
2. Android: Add to `android/app/src/main/AndroidManifest.xml`:
   ```xml
   <meta-data
       android:name="com.google.android.geo.API_KEY"
       android:value="YOUR_GOOGLE_MAPS_KEY_HERE"/>
   ```
3. Set `GOOGLE_MAPS_API_KEY` in `backend/.env`.

---

## 🔔 Geofencing & Distance-Based Approaching Notification
The notification engine uses the **Haversine formula** to calculate distance between the bus's latest GPS coordinate and each student's registered pickup point:
- **Threshold:** Configurable (default `750` meters).
- **Duplicate Suppression:** Ensures only one approaching alert is triggered per student per trip.
- **Parent Sync:** Automatically alerts linked parents when their child's bus approaches the stop.
- **Modular AI Interface:** Structured to allow drop-in integration of scikit-learn Random Forest regression ETA models.

---

## 🛡️ Security & Institutional Compliance
- Zero plaintext password storage (bcrypt salted hashing).
- JWT token authentication on all protected endpoints.
- Server-side RBAC denying unauthorized action attempts.
- No public Admin registration; admin privileges restricted to institutional configuration.
- Audit logging for all critical operations (approvals, rejections, permission alterations).

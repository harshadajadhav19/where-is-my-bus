-- WHERE IS MY BUS? — Development Seed Data
-- Passwords for all seeded users: Password@123
-- Bcrypt Hash ($2a$10$7zB3vV0uO1pE9gK9s5mGeuJ8WzG9H5M3X2Q4F1y8L3t8P2a1N6X.): Password@123

USE where_is_my_bus_db;

-- 1. Insert Users
INSERT INTO users (id, role, full_name, email, phone, password_hash, is_active) VALUES
(1, 'ADMIN', 'Prof. Rajesh Kulkarni (Transport Head)', 'admin@sgi.edu.in', '9822011223', '$2a$10$tM3Lsm1a/8V1O6p7j5vOveoGq9l5X7Oa0cZ8sN0H9V3VqJ9pY3q3K', 1),
(2, 'DRIVER', 'Namdeo Patil', 'driver@sgi.edu.in', '9890123456', '$2a$10$tM3Lsm1a/8V1O6p7j5vOveoGq9l5X7Oa0cZ8sN0H9V3VqJ9pY3q3K', 1),
(3, 'COORDINATOR', 'Dr. Snehal Shinde (Faculty Coordinator)', 'coordinator@sgi.edu.in', '9765432109', '$2a$10$tM3Lsm1a/8V1O6p7j5vOveoGq9l5X7Oa0cZ8sN0H9V3VqJ9pY3q3K', 1),
(4, 'STUDENT', 'Aditya R. Jadhav', 'student@sgi.edu.in', '9123456780', '$2a$10$tM3Lsm1a/8V1O6p7j5vOveoGq9l5X7Oa0cZ8sN0H9V3VqJ9pY3q3K', 1),
(5, 'PARENT', 'Ramesh Jadhav', 'parent@sgi.edu.in', '9822998877', '$2a$10$tM3Lsm1a/8V1O6p7j5vOveoGq9l5X7Oa0cZ8sN0H9V3VqJ9pY3q3K', 1),
(6, 'STAFF', 'Prof. Anjali Deshmukh', 'staff@sgi.edu.in', '9422334455', '$2a$10$tM3Lsm1a/8V1O6p7j5vOveoGq9l5X7Oa0cZ8sN0H9V3VqJ9pY3q3K', 1)
ON DUPLICATE KEY UPDATE full_name=VALUES(full_name);

-- 2. Insert Buses
INSERT INTO buses (id, bus_number, capacity, model, is_active) VALUES
(1, 'MH-09-CV-1001', 52, 'Tata Starbus Ultra AC', 1),
(2, 'MH-09-CV-1002', 45, 'Ashok Leyland Sunshine', 1),
(3, 'MH-09-CV-1003', 50, 'Eicher Skyline Pro', 1)
ON DUPLICATE KEY UPDATE bus_number=VALUES(bus_number);

-- 3. Insert Routes
INSERT INTO routes (id, route_name, start_point, end_point, distance_km, is_active) VALUES
(1, 'Route 1: Kolhapur CBS to SGI Campus', 'Kolhapur Central Bus Stand', 'SGI Main Campus Atigre', 24.50, 1),
(2, 'Route 2: Sangli Stand to SGI Campus', 'Sangli ST Stand', 'SGI Main Campus Atigre', 28.00, 1),
(3, 'Route 3: Ichalkaranji to SGI Campus', 'Ichalkaranji Bus Depot', 'SGI Main Campus Atigre', 18.50, 1)
ON DUPLICATE KEY UPDATE route_name=VALUES(route_name);

-- 4. Route Stops for Route 1
INSERT INTO route_stops (route_id, stop_name, stop_order, latitude, longitude, eta_from_start_mins) VALUES
(1, 'Kolhapur CBS (Central Bus Stand)', 1, 16.70320000, 74.24350000, 0),
(1, 'Kawala Naka Chowk', 2, 16.70880000, 74.25410000, 10),
(1, 'Shiroli Naka / MIDC Gate', 3, 16.73200000, 74.28900000, 25),
(1, 'SGI Main Campus Gate (Atigre)', 4, 16.74310000, 74.37040000, 45)
ON DUPLICATE KEY UPDATE stop_name=VALUES(stop_name);

-- 5. Student Profile
INSERT INTO student_profiles (id, user_id, pickup_point, pickup_lat, pickup_lng, drop_location, drop_lat, drop_lng, assigned_bus_id, assigned_route_id, parent_phone, fee_status) VALUES
(1, 4, 'Kawala Naka Chowk', 16.70880000, 74.25410000, 'SGI Main Campus Gate (Atigre)', 16.74310000, 74.37040000, 1, 1, '9822998877', 'APPROVED')
ON DUPLICATE KEY UPDATE pickup_point=VALUES(pickup_point);

-- 6. Parent Profile & Link
INSERT INTO parent_profiles (id, user_id) VALUES (1, 5) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id);
INSERT INTO parent_student_links (parent_user_id, student_user_id, created_by_admin_id) VALUES
(5, 4, 1)
ON DUPLICATE KEY UPDATE created_by_admin_id=VALUES(created_by_admin_id);

-- 7. Staff Profile
INSERT INTO staff_profiles (id, user_id, pickup_point, pickup_lat, pickup_lng, drop_location, drop_lat, drop_lng, assigned_bus_id, assigned_route_id, transport_status, salary_deduction_consent) VALUES
(1, 6, 'Shiroli Naka / MIDC Gate', 16.73200000, 74.28900000, 'SGI Main Campus Gate (Atigre)', 16.74310000, 74.37040000, 1, 1, 'APPROVED', 1)
ON DUPLICATE KEY UPDATE pickup_point=VALUES(pickup_point);

-- 8. Driver Profile
INSERT INTO driver_profiles (id, user_id, assigned_bus_id, assigned_route_id, license_number) VALUES
(1, 2, 1, 1, 'MH-09-2015-004381')
ON DUPLICATE KEY UPDATE license_number=VALUES(license_number);

-- 9. Coordinator Profile
INSERT INTO coordinator_profiles (id, user_id, assigned_bus_id, assigned_route_id, department) VALUES
(1, 3, 1, 1, 'Computer Science & Engineering')
ON DUPLICATE KEY UPDATE department=VALUES(department);

-- 10. Bus Assignments
INSERT INTO bus_assignments (id, bus_id, driver_id, coordinator_id, route_id, academic_year, is_active) VALUES
(1, 1, 2, 3, 1, '2026-2027', 1)
ON DUPLICATE KEY UPDATE academic_year=VALUES(academic_year);

-- 11. Student Fee Receipt
INSERT INTO student_fee_receipts (id, student_profile_id, receipt_url, receipt_original_name, amount, term_semester, status, reviewed_by_admin_id, reviewed_at) VALUES
(1, 1, '/uploads/sample_receipt_aditya.pdf', 'SGI_Bus_Fee_Aditya_2026.pdf', 14500.00, 'Annual 2026-2027', 'APPROVED', 1, NOW())
ON DUPLICATE KEY UPDATE status=VALUES(status);

-- 12. Trip Controller Permission (Initially coordinator permission granted by admin)
INSERT INTO trip_controller_permissions (bus_id, coordinator_user_id, is_permitted, granted_by_admin_id) VALUES
(1, 3, 1, 1)
ON DUPLICATE KEY UPDATE is_permitted=VALUES(is_permitted);

-- 13. Sample Notifications
INSERT INTO notifications (user_id, bus_id, title, message, type, is_read) VALUES
(4, 1, 'Welcome to Where Is My Bus?', 'Your college bus transport registration has been approved for Bus MH-09-CV-1001.', 'FEE_STATUS', 0),
(5, 1, 'Child Transport Active', 'Your child Aditya Jadhav is assigned to Bus MH-09-CV-1001. Track the bus in real time.', 'GENERAL', 0),
(6, 1, 'Staff Transport Approved', 'Your salary deduction transport has been confirmed for Bus MH-09-CV-1001.', 'GENERAL', 0)
ON DUPLICATE KEY UPDATE title=VALUES(title);

-- 14. Sample Lost & Found Item
INSERT INTO lost_found_items (user_id, bus_id, type, title, description, item_date, status) VALUES
(4, 1, 'LOST', 'Blue Water Bottle (Milton)', 'Left on seat number 14 during morning commute.', '2026-10-23', 'OPEN')
ON DUPLICATE KEY UPDATE title=VALUES(title);

# AIETNEST Privacy Policy

**Effective Date:** December 2026  
**Institution / Developer:** AIET Hostel Administration (Replace with your legal entity name and official contact email before publishing)

## 1. Overview
AIETNEST is the hostel management mobile and web application for students, wardens, faculty, administrative officers, and campus gate security staff. This policy explains what data we collect, how we use and protect it, and how you can delete your account and personal data.

## 2. Information We Collect
- **Account & Identity Data:** University Seat Number (USN), full name, institutional email address, branch, semester, hostel block, room number, and phone/guardian emergency contact numbers.
- **Authentication Data:** Passwords are never stored in plain text; they are hashed using salted `scrypt`. Session tokens are stored inside hardware-backed device storage (`expo-secure-store`) on Android/iOS and memory-only on web.
- **Operational Records:** Outing passes, leave applications, gate check-in/check-out logs, hostel grievances, mess ratings/photos (optional), AO petitions, vehicle transit bookings, and health room logs recorded by hostel authorities.
- **Device & Photos (Optional):** Camera/gallery access is used only when a student voluntarily uploads a profile photo, grievance attachment, mess inspection photo, or medical leave certificate.

## 3. How We Use Information
- Issue, verify, and audit student outing passes, homepasses, and gate movements.
- Route leave requests across Warden, SWO, HOD, and AO approval tiers.
- Coordinate hostel maintenance, mess quality, health room care, and campus transit.
- Maintain security audit logs and prevent unauthorized access or brute-force attempts.

## 4. Data Storage & Security
- Production data is stored in an encrypted **PostgreSQL** database with parameterized SQL queries and ACID transactions.
- All production API communication is enforced over **HTTPS/TLS**.
- Role-based access control (RBAC) restricts each desk (`Student`, `Guard`, `Warden`, `SWO`, `HOD`, `AO`) to the minimum data needed for its duties.
- We do **not** sell, rent, or share student data with third-party advertisers or data brokers.

## 5. Offline Caching
When offline, AIETNEST caches verified snapshots locally using SHA-256 checksummed storage and queues pending student writes securely until connectivity returns.

## 6. Data Retention & Account Deletion
To preserve campus safety, curfew, and audit integrity, students cannot self-delete accounts directly inside the app. Students may request account deletion or data removal at any time by contacting the **Administrative Officer (AO) desk** or emailing `REPLACE_WITH_SUPPORT_EMAIL@aiet.edu.in` (include your USN).

When an account is deleted by the AO:
- Your authentication credentials, profile record, device binding, and notifications are permanently removed.
- Personal contact details (`studentName`, `contactNumber`, `emergencyContact`) on historical gate/pass records are anonymized while retaining non-identifying timestamps required for institutional safety audits.

## 7. Children's Privacy
AIETNEST is intended for enrolled college students (18+) and authorized institutional staff.

## 8. Contact
For privacy questions or grievances, contact:  
**AIET Hostel Administration / Data Protection Contact**  
Email: `REPLACE_WITH_SUPPORT_EMAIL@aiet.edu.in`

# Initial Firestore data model proposal

Canonical collections (subject to schema review before any live database changes):
- users, admin_roles
- courses, semesters, subjects, content
- packages, orders, payments, entitlements
- coupons, referrals
- result_registrations, result_queue, result_outputs, result_sources, result_seen_events, result_logs
- notifications, notification_preferences
- doubts, helpdesk_threads, university_notices, timetables
- audit_logs, system_settings

Every private record must have explicit ownership, timestamps, schemaVersion and bounded field sizes. Do not expose student PII in public catalog or status endpoints. This document is a design proposal; no live Firestore collections have been created or modified.

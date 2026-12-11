# Requirement Traceability Matrix

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering  
> Ensures every mandatory requirement maps cleanly to business rules, user stories, acceptance criteria, and planned test categories.

| Functional Requirement | Requirement Title | Business Rules | User Story | Acceptance Criteria | Planned Test Categories |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **FR-AUTH-001** | User Registration | BR-AUTH-001, BR-AUTH-002 | US-AUTH-01 | AC-AUTH-01, AC-AUTH-02, AC-AUTH-03 | Unit, API Integration, DB Unique (`LOWER(email)`), Frontend Component |
| **FR-AUTH-002** | User Login | BR-AUTH-003 | US-AUTH-02 | AC-AUTH-04 | Unit, API Integration, Frontend Component |
| **FR-AUTH-003** | Token Validation & Protected Endpoints | BR-AUTH-004 | US-AUTH-02, US-BOOK-01..03 | AC-AUTH-05 | API Integration (Security) |
| **FR-AUTH-004** | Role-Based Access Control (RBAC) | BR-AUTH-005 | US-ADMIN-01..04 | AC-AUTH-05 | API Integration (Security) |
| **FR-AUTH-005** | Logout | BR-AUTH-004 | US-AUTH-03 | *(UI session clear check)* | Frontend Component / E2E |
| **FR-EVENT-001** | View Upcoming Events | BR-EVT-006, BR-EVT-007 | US-DISC-01 | AC-DISC-01 | Unit, API Integration, Frontend Component |
| **FR-EVENT-002** | Search & Filter Events | BR-EVT-008 | US-DISC-02, US-DISC-03 | AC-DISC-02, AC-DISC-03 | Unit, API Integration, Frontend Component |
| **FR-EVENT-003** | View Event Details | BR-EVT-001 | US-DISC-04 | AC-DISC-01 | API Integration, Frontend Component |
| **FR-BOOK-001** | Book Tickets | BR-BOOK-001..007 | US-BOOK-01 | AC-BOOK-01..06 | Unit, API Integration, Concurrency (`FOR UPDATE` + `CHECK` Constraints) |
| **FR-BOOK-002** | View Booking Confirmation | BR-BOOK-006 | US-BOOK-02 | AC-BOOK-01 | Frontend Component / E2E |
| **FR-BOOK-003** | View My Bookings | BR-BOOK-006 | US-BOOK-03 | AC-BOOK-06, AC-BOOK-07 | API Integration, DB Index (`user_id, booked_at`), Frontend Component |
| **FR-CANCEL-001** | Cancel Eligible Booking | BR-CANC-001..006 | US-CANC-01 | AC-CANC-01..04 | Unit, API Integration, Concurrency (`FOR UPDATE` + Capacity `CHECK`) |
| **FR-ADMIN-001** | Create Event | BR-EVT-001..005 | US-ADMIN-01 | AC-ADMIN-01, AC-ADMIN-02 | Unit, API Integration, DB Unique (`UPPER(event_code)`), Frontend Component |
| **FR-ADMIN-002** | Update Event Metadata | BR-EVT-001..005, BR-EVT-009 | US-ADMIN-02 | AC-ADMIN-02, AC-ADMIN-03 | Unit, API Integration, DB Unique (`UPPER(event_code)`), Frontend Component |
| **FR-ADMIN-003** | Add Additional Seats | BR-EVT-005, BR-EVT-009 | US-ADMIN-03 | AC-ADMIN-04 | Unit, API Integration, Concurrency Integration |
| **FR-ADMIN-004** | Delete Event | BR-EVT-010 | US-ADMIN-04 | AC-ADMIN-05 | Unit, API Integration, DB FK (`ON DELETE RESTRICT`) |
| **FR-UI-001** | Responsive Web UI | — | All | *(Responsive layout & E2E)* | Frontend Component, E2E |
| **FR-UI-002** | Double-Submit Guard | BR-BOOK-007, BR-CANC-006 | US-BOOK-01, US-CANC-01 | *(Disabled state during request)* | Frontend Component |

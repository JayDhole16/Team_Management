# Employee onboarding flow — invite code, register, face scan

Requirements: PRD O-9, O-11, O-12, E-0, A-3. Design: ARCHITECTURE sections 4, 6, 8, 10. Built in Phases 1 (API), 3 (UI), 9 (face step).

## 1. The flow
```
OWNER (dashboard)                SERVER                        NEW EMPLOYEE (login page)
Add new employee
 - work type (Office default;
   Field, Freelancer; Phase 15)
 - device mode (required, not
   asked for Field)
 - job role, note (optional)
 -- POST /codes/invite ------->  create code, store hash,
 <-- code shown ONCE + 10:00     expires in 10 min
     countdown, Copy, Revoke
 share code (WhatsApp / in person) ---------------------------->  "Register as employee"
                                                                  Step 1  Enter code
                                 <-- POST /register/claim ------
                                 code ACTIVE and not expired?
                                 yes: status CLAIMED, return a
                                 registration token (30 min)
                                 no: generic error
                                                                  Step 2  Name, email, password,
                                                                          job role, phone (optional)
                                                                  Step 3  Consent (tracking + face)
                                                                  Step 4  Face scan (on this device)
                                 <-- POST /register/complete ---
                                 ONE transaction:
                                  validate token + fields
                                  duplicate-face check (R)
                                  create user (ACTIVE)
                                  save encrypted face template
                                  record consent
                                  code -> USED, audit log
 toast "Rahul registered"  <---  emit employee:registered
                                                                  Step 5  Success: download the desktop
                                                                          agent, then log in
```
Nothing is saved for the employee until Step 4 completes, so there are no half-created accounts. If the employee abandons the wizard, the code simply ends up CLAIMED-then-expired and the owner issues a new one.

## 2. Screens

### Owner
- **Employees page** has an "Add new employee" button.
- **Add new employee modal:** work type (Office worker pre-selected, Field worker, Freelancer; Phase 15), device mode (Company MacBook / Personal, required, no default; hidden for a field worker, who has no desktop agent: the server stores PERSONAL, unused), job role (optional, if chosen it is locked for the employee), note (optional). Since 2026-12-15, for Office and Field workers: **Full time or part time** (part time: working hours a day without breaks, 1h to 7h 45m in 15-minute steps, and how many Lunch breaks of 30 min (0-2) and Tea breaks of 15 min (0-4)), and **Monthly salary** (optional; a field worker's salary needs the rate per km, 0 if none). A freelancer gets neither (paid per task). "Generate code". The server refuses a field invite with a device mode and any other invite without one, a part-time or salaried freelancer, and a field salary without a rate. The schedule and salary are stored on the code and copied to the employee in the same transaction that creates the account (the salary is audited as `salary.changed` with `fromInvite`, never the amount). The employee never sees them in the wizard and the complete body cannot carry them (strict schema).
- **Code panel:** big code grouped like `K7M4-Q9XB`, countdown from 10:00, Copy button, Revoke button. A warning says it is shown only once. After expiry or closing, the code cannot be shown again (only a hash is stored); the owner generates a new one.
- **Pending invites list:** note, work type, device mode (not for a field worker), full or part time and the salary (2026-12-15), status (Active, Claimed, Used, Expired, Revoked), time left, Revoke.
- **Toast** when someone registers; **security alert** on duplicate-face rejection or too many wrong codes.
- **Employee detail:** edit role, work type (Phase 15: not while they are working; to Field signs out their desktop agents), device mode, idle interval, full or part time (2026-12-15; not for a freelancer); (R) "Issue password-reset code", (R) "Issue face re-scan code"; Deactivate (signs out everywhere, deletes face template, keeps history).

### New employee (login page)
The login page has three links: **Login**, **Register as employee** (renamed **Register with a code** in Phase 19, when client codes came), **Forgot password? (ask the owner for a reset code)**.

| Step | Screen | Rules |
|---|---|---|
| 1 | Enter code | Case-insensitive, dashes optional. Any failure shows: "This code is invalid or has expired. Ask the owner for a new one." |
| 2 | Details | Name 2-80 chars. Email valid and unique (case-insensitive). Password at least 10 characters, entered twice, not a common password. Job role from the list (locked if the owner preset it). Phone optional. There is NO editable device-mode field. A read-only line shows "Device type: Company MacBook (set by the owner)" or "Personal laptop", with a confirm tick ("This is the MacBook Leaders Key gave me" or "This is my own laptop"). The confirm is only a statement; the server uses the owner's value, and a mismatch (for example a Windows agent on a company-MacBook account) raises an alert to the owner. Phase 15: a read-only "Work type: Office worker / Field worker / Freelancer (set by the owner)" line; a field worker sees no device line and no tick. The complete body cannot carry a work type (strict schema): the code's value is used. |
| 3 | Consent | Plain-language text: what is tracked (work hours, activity, camera checks), that one profile photo is stored (encrypted, owner-only, deleted on leaving) and no other images or video ever are, who sees the data. Must be accepted. Version and time are recorded. |
| 4 | Face scan | Guided: look straight, slightly left, slightly right (about 5 frames). Quality checks: exactly one face, large enough, bright enough, sharp. Visible camera indicator. Frames are discarded immediately; only the averaged template is sent, plus ONE profile photo that the employee sees and confirms first (retake allowed). Clear messages for permission denied or no camera. |
| 5 | Done | "You are registered." Shows download links for the desktop agent (matching the device mode the owner chose) and a Log in button. Phase 15: a field worker is told to open the website on their phone, log in and add it to the home screen (no agent), and that the location is saved only at Start day, check-ins and End day; a freelancer is told that nothing is blocked on their computer. |

## 3. Code states
`ACTIVE` -> `CLAIMED` (employee entered it; registration window of 30 min starts) -> `USED` (registration completed).
`ACTIVE` -> `EXPIRED` (10 min passed) · `ACTIVE` -> `REVOKED` (owner cancelled) · `CLAIMED` -> `EXPIRED` (30 min passed without completing).
A code can be used exactly once. Purposes: `INVITE`, (R) `PASSWORD_RESET`, (R) `FACE_RESCAN` (these two are tied to one existing employee).

## 4. Security rules
1. Code: 8 characters from an unambiguous alphabet (no 0, O, 1, I, L), crypto-random, stored only as a keyed hash.
2. Claim endpoint: max 5 failures per IP per 15 minutes, plus a global failure cap. Hitting the cap raises a `security:alert` to the owner.
3. One generic error message for every failure (wrong, expired, revoked, used). No hints.
4. Registration token: random, hashed, bound to the code, 30 minutes, single use.
5. The server decides device mode and anything owner-only. The register payload is validated with a strict Zod schema that rejects unknown fields.
6. HTTPS only (also needed for browser camera access).
7. Audit log entries for: code created, revoked, claimed, used, registration completed, claim failures (aggregated), duplicate-face rejection.
8. Face data: no images except the one confirmed profile photo (encrypted at rest, owner-only, deleted on deactivation). Template encrypted at rest. Duplicate-face check (R) so one person cannot hold two accounts.

## 5. Password reset and face re-scan (R, no email server)
- **Forgot password:** employee tells the owner, owner issues a PASSWORD_RESET code for that employee, employee enters email + code + new password on the login page. Same 10-minute rules.
- **Face re-scan:** owner issues a FACE_RESCAN code; employee enters it in the web app or agent and repeats the face step. The old template is replaced.
- **Deactivate / reactivate:** deactivation blocks login, revokes tokens, deletes the face template. Reactivation requires a new FACE_RESCAN code.

## 6. Edge cases to handle
- Code entered twice in two tabs: the second gets the generic error.
- Employee claims the code, then closes the browser or loses the page: the code is already CLAIMED and cannot be claimed again, so the owner issues a new one. This is the simple, safe default; revisit only if it happens often.
- Email already registered: tell the employee this email is already registered and to contact the owner (this is the one place a specific message is acceptable because the employee is already authenticated by the code).
- Camera denied or missing: registration cannot complete while FACE_ENROLLMENT_REQUIRED=true; show how to enable the camera.
- Owner pre-set a job role: the role field is shown but locked.
- Device mode COMPANY_MACBOOK but the agent later reports Windows: raise a device-mismatch event to the owner.
- Network drop at the final step: `/register/complete` is idempotent per registration token (a retry after success returns success, not a duplicate user).
- Face library or model changes: `face_model_version` mismatch forces a re-scan code.
- Owner deactivates an employee mid-session: session closes, agent shows signed-out screen.

## 7. Tests to write
- Code lifecycle: valid, expired at exactly 10 min, revoked, reused, wrong code, wrong purpose.
- Rate limit: 6th failed claim from one IP is blocked; successful claim does not reset the counter for other IPs.
- Claim token: expires at 30 min, single use, cannot be used with a different code.
- Complete: atomic (force a failure after the user insert and assert nothing persists), duplicate email in different case, weak password, missing consent, unknown job role, extra field `deviceMode` rejected.
- Duplicate face: second registration with the same template is rejected and an alert is emitted.
- RBAC: employee token cannot call /codes/*; no token gets 401.
- Playwright: owner generates code -> employee registers -> owner sees toast -> employee logs in and the timer starts.
- Idempotency: retry of /register/complete returns the same result.

## Clients (Phase 19, 2026-12-16)
- **Owner:** Add new employee (or Clients, Add new client) has "Who are you adding? Employee / Client". A client code has only a note; it is a CLIENT_INVITE code with every rule above (random, hashed, single use, 10 minutes, rate-limited claim, one generic error). A database check stops a client code from carrying any employee term.
- **Client:** the login page link is "Register with a code" (employees use it too). The same code box answers `kind: CLIENT`, and the client wizard follows: Your details (name, company optional, email, password twice, phone optional), Client terms (their own text: what is stored, only the owner reads it, nothing is tracked), Account ready (log in; no desktop agent). `POST /register/client` is strict (no role, job role or device can be sent) and creates the account in one transaction (code USED, user with role CLIENT, terms acceptance, audit); a retry after success returns the same account.
- An employee code never finishes as a client and a client code never finishes as an employee (the same generic code error).
- The owner can issue a password-reset code for a client (never a face re-scan code). Remove signs the client out everywhere and deletes their push subscriptions; their requests and chat stay.
- Client terms v2 (`client-2026-12-v2`, 2026-12-16) add how long data is kept (until the owner deletes it, or the client asks for it to be erased) and what erasing removes. New registrations must accept v2 (`TERMS_OUTDATED` for v1); clients who accepted v1 keep working. When a client asks, the owner removes them and then presses **Erase data**: their details, requests and chat are deleted for good and the account cannot be brought back (a new code makes a new account).

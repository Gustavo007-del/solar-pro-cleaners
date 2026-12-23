# Solar Service and annual care plans

## Release checklist

1. Back up PostgreSQL and verify the restore procedure. Test on staging first. Use the existing deployment secrets, database connection and business timezone. Keep the web service and worker on the same database.
2. From `backend`, install the updated requirements and migrate once from a controlled deployment process.

   ```powershell
   uv run --python 3.12 --with-requirements requirements.txt alembic upgrade head
   uv run --python 3.12 --with-requirements requirements.txt alembic current
   ```

   Expect `20261223_0014`. The migration adds tables with row security, two internal booking types and three private plan templates. As with the existing private tables, use the authorized server database role. Direct access by Supabase anonymous and authenticated client roles is revoked. If migration fails, inspect the database log, fix the cause and retry. Keep the data and roll back the application version if necessary. Never drop the tables to undo a release.
3. Deploy FastAPI and the Next.js dashboard. Keep both dashboard API URLs and allowed origins as configured for existing bookings. Test with an owner or admin. Staff cannot manage contracts, quotes, payments or private photos.
4. Start the existing notification worker independently of FastAPI.

   ```powershell
   uv run --python 3.12 --with-requirements requirements.txt python -m app.modules.notifications.worker
   ```

   Keep it running. A PC worker stops when the PC sleeps. The worker checks maintenance about every five minutes, drains batches using `NOTIFICATION_CLAIM_LIMIT`, and uses the existing Expo delivery queue. If offline, pending campaigns wait. It recovers outstanding visits for active terms and marks expired terms on restart. Date-specific reminders can be missed during downtime. Review overdue and expiring plans manually after downtime.
5. Review pricing, included work and privacy disclosures. Publish each agreed plan in **AMC Management → Plans**. The app lists only published plans. Keep a plan private for a custom agreement and enrol the customer from the dashboard.
6. Install mobile dependencies from the lockfile and create a new native build. The image picker and file sharing require native modules. Verify English and Malayalam, large text, camera roll, report sharing and opted-in push notifications on a physical device before release.

## Private service photos

Create a private Supabase Storage bucket. Leave public reads off. Configure only the backend with `PRIVATE_MEDIA_ORIGIN` (HTTPS project origin without a slash), `PRIVATE_MEDIA_BUCKET` and `PRIVATE_MEDIA_KEY` (server-only Supabase secret or service role key). Never include the key in Expo or Next.js. Leave all three empty to disable attachments. A booking can still be submitted.

The service accepts up to three JPEG or PNG images per stage. The upload limit is 3 MiB or the configured `PRIVATE_MEDIA_MAX_BYTES`, whichever is smaller, with a 20 megapixel ceiling. The server re-encodes images without original metadata. A private object key stays in PostgreSQL. Read links expire after two minutes. Limit ingress bodies to 4,201,024 bytes on the photo routes, retaining existing limits elsewhere. Test access as the owner and a second customer. Set retention and backup procedures for the private bucket separately from PostgreSQL and review orphaned objects after failed uploads.

## Daily operations

- **Solar Service** receives requests even without an address, date or photo. Open the booking, fill missing details, confirm, and assign a technician. Start inspection, record findings and enter inspection, labour and parts charges in whole rupees. The labour discount is captured when the request is made and rounded down to whole rupees. The customer approves or declines the itemized estimate in My Bookings. If declined, submit a revised estimate or unassign and cancel. Only proceed with approved repairs. Save the report and final charge, attach photos before closing, then complete the job. The final charge cannot exceed the approved estimate.
- **AMC Management → Members** shows requests and existing terms. Verify receipt of cash, UPI or bank transfer independently. Record payment with any agreed discount. Transfers need a reference. This records a receipt and activates the contract without charging the customer online. One active, paused or pending contract is allowed per customer.
- A term begins on activation. The first cleaning and inspection are due that day. Later visits follow the original day of the month, clamped to shorter months. Combined checkups are spread across the cleaning calendar. The worker creates a pending booking seven days before each due date. A closed or overdue date needs follow-up. Open **Calendar** to review requests and missed visits. Unassign before moving an assigned visit. Use **Reports** or the booking itself to start work, record the included work at zero extra charge and complete it. Use Solar Service for separately quoted repairs. Completion consumes visit balances.
- **Pause** cancels pending or confirmed work and retains the calendar for resumption. Unassign first if necessary. The expiry date stays fixed unless extended. **Cancel** preserves records and does not refund money. Handle refunds separately. Review renewal requests and create the next pending term after expiry. The new agreement uses current pricing. No automatic debit or renewal occurs.
- Reminder windows are three days and one day before visits, then 30 and seven days before expiry. Activation, estimate, appointment change, assignment, completion and expiry messages are also queued. Customer notification preferences and operating system permission still apply.
- Dashboard sales count payments this month. Revenue sums recorded payments this calendar year. Renewal rate counts activated linked renewals divided by expired contracts. The week includes today and the next six days. Visits needing follow-up stay visible after expiry.

## Verification

Point `TEST_POSTGRES_URL` at a disposable local PostgreSQL cluster with permission to create temporary databases. From `backend` run `python -m tests.run_maintenance_integration`, `python -m tests.run_notification_integration`, `python -m tests.run_mobile_integration` and `python ../admin-dashboard/tests/run_integration.py` inside the project environment. Install both JavaScript workspaces first. Test databases are created and removed by the runners. The maintenance suite simulates object storage and does not send real push messages.

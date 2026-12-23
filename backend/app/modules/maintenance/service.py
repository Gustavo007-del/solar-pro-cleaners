from calendar import monthrange
from datetime import date, timedelta
from uuid import UUID, uuid4, uuid5

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.core.exceptions import AppError
from app.modules.admins.reporting_dates import business_zone
from app.modules.bookings.models import Booking
from app.modules.bookings.schemas import BookingCreate, BookingAddressInput
from app.modules.bookings.service import create_booking_for_locked_customer, validate_booking_details
from app.modules.customers.credentials import utc_now
from app.modules.maintenance.models import Estimate, History, Payment, Plan, Report, Subscription, Visit
from app.modules.notifications.models import NotificationCampaign

SOLAR = UUID("621a2071-c190-445b-a2af-c28857b90001")
AMC = UUID("621a2071-c190-445b-a2af-c28857b90002")
LIVE = ("active", "paused", "pending")


def require(ok, message="That action is unavailable. Refresh and try again."):
    if not ok:
        raise AppError(409, "maintenance_conflict", message)


def found(record):
    if record is None:
        raise AppError(404, "maintenance_missing", "Maintenance record not found.")
    return record


def today(db):
    return utc_now().astimezone(business_zone(db)).date()


def plus_months(start, months):
    years, month = divmod(start.month - 1 + months, 12)
    year = start.year + years
    return date(year, month + 1, min(start.day, monthrange(year, month + 1)[1]))


def calendar(start, visits, checks):
    inspection_indices = {i * visits // checks for i in range(checks)}
    return [(plus_months(start, i * 12 // visits), i in inspection_indices) for i in range(visits)]


def notify(db, admin, customer, title, message, booking=None, key=None):
    if not admin:
        return
    db.execute(insert(NotificationCampaign).values(
        title=title, message=message, notification_type="service_update", recipient_type="selected_customers",
        customer_ids=[str(customer)], destination="booking" if booking else "home", booking_id=booking,
        custom_data={}, schedule={"mode": "now"}, next_run_at=utc_now(), status="scheduled",
        created_by_admin_id=admin, request_id=uuid5(AMC, key) if key else uuid4(),
    ).on_conflict_do_nothing(index_elements=["created_by_admin_id", "request_id"]))


def log(db, sub, event, admin=None):
    db.add(History(subscription_id=sub.id, event=event, admin_id=admin))


def enroll(db, customer, plan_id, address, admin=None, previous=None):
    require(customer.is_active, "Customer is inactive.")
    require(not db.scalar(select(Subscription.id).where(
        Subscription.customer_id == customer.id, Subscription.status.in_(LIVE)
    )), "An active or pending plan already exists.")
    plan = found(db.get(Plan, plan_id, with_for_update=True))
    require(admin or plan.published, "This plan is unavailable.")
    capacity = customer.solar_capacity_kv
    price = plan.terms["capacities"].get(str(capacity), plan.terms["price"])
    sub = Subscription(customer_id=customer.id, plan_id=plan_id, price=price, status="pending",
                       terms={**plan.terms, "name": plan.name, "capacity": capacity}, address=address,
                       previous_id=previous)
    db.add(sub)
    db.flush()
    log(db, sub, "Renewal requested" if previous else "Plan requested", admin)
    return sub


def generate(db, sub, visit, customer, day):
    if visit.booking_id or visit.due > day + timedelta(days=7) or sub.status != "active" or day > sub.ends:
        return
    address = BookingAddressInput(address_line=sub.address, location_source="manual") if sub.address else None
    due = visit.due if visit.due >= day else None
    if due:
        try:
            validate_booking_details(db, due, address)
        except AppError as exc:
            if exc.code not in ("service_date_unavailable", "invalid_service_date"):
                raise
            due = None  # Keep the entitlement visible for manual follow-up.
    name = "AMC Cleaning + Checkup" if visit.inspection else "AMC Cleaning"
    instructions = f"{sub.terms['name']} • Visit {visit.number}, due {visit.due.isoformat()}."
    if visit.inspection:
        instructions += " Inspect inverter" + (" and wiring." if sub.terms["wiring"] else ".")
    details = create_booking_for_locked_customer(
        db, customer, BookingCreate(service_id=AMC, service_date=due, address=address,
                                    customer_instructions=instructions),
        admin_id=sub.admin_id, internal_name=name,
    )
    visit.booking_id = details.id
    log(db, sub, f"Visit {visit.number} booked • {details.booking_reference}")


def activate(db, sub, data, actor, customer):
    require(sub.status == "pending" and customer.is_active)
    require(data.discount <= sub.price, "Discount exceeds plan price.")
    start = today(db)
    sub.status, sub.starts, sub.admin_id = "active", start, actor
    sub.ends = plus_months(start, 12) - timedelta(days=1)
    sub.request = None
    sub.address = data.address or sub.address
    db.add(Payment(subscription_id=sub.id, amount=sub.price - data.discount, method=data.method,
                   reference=data.reference, receipt="AMC-" + uuid4().hex[:14].upper()))
    for number, (due, check) in enumerate(calendar(start, sub.terms["visits"], sub.terms["checks"]), 1):
        visit = Visit(subscription_id=sub.id, number=number, due=due, inspection=check)
        db.add(visit)
        generate(db, sub, visit, customer, start)
    log(db, sub, "Activated • payment recorded", actor)
    notify(db, actor, sub.customer_id, "Your care plan is active", "View your visit calendar in My Plan.")


def change(db, sub, data, actor, customer):
    action = data.action
    if action == "renew":
        require(sub.status == "expired", "Renew after the current term ends.")
        require(not db.scalar(select(Subscription.id).where(Subscription.previous_id == sub.id)),
                "A renewal was already created for this plan.")
        sub.request = None
        enroll(db, customer, sub.plan_id, sub.address, actor, sub.id)
    elif action == "dismiss":
        require(sub.request)
        sub.request = None
    elif action == "extend":
        require(sub.status in ("active", "paused"))
        sub.ends += timedelta(days=data.days)
    elif action == "resume":
        require(sub.status == "paused" and sub.ends >= today(db))
        sub.status = "active"
    else:
        require(sub.status in LIVE if action == "cancel" else sub.status == "active")
        open_jobs = db.scalars(select(Booking).join(Visit, Visit.booking_id == Booking.id).where(
            Visit.subscription_id == sub.id, Booking.status.not_in(("cancelled", "completed"))
        ).with_for_update(of=Booking)).all()
        require(all(b.status in ("pending", "confirmed") for b in open_jobs),
                "Finish or unassign the technician before pausing or cancelling.")
        from app.modules.bookings.transitions import transition_locked_booking
        for b in open_jobs:
            transition_locked_booking(db, b, "cancelled", utc_now(), actor_type="admin", actor_id=actor,
                                      public_cancellation_reason="Plan " + action)
            if action == "pause":
                db.scalar(select(Visit).where(Visit.booking_id == b.id)).booking_id = None
        sub.status = "paused" if action == "pause" else "cancelled"
        if action == "cancel":
            sub.request = None
    log(db, sub, action + (f" until {sub.ends}" if action == "extend" else ""), actor)


def latest(db, booking_id):
    return db.scalar(select(Estimate).where(Estimate.booking_id == booking_id)
                     .order_by(Estimate.created_at.desc(), Estimate.id.desc()).limit(1))


def transition(db, b, target, actor, actor_type):
    if b.service_id not in (SOLAR, AMC) or target not in ("completed", "assigned"):
        return
    if target == "completed":
        if b.service_id == SOLAR:
            quote = latest(db, b.id)
            require(quote and quote.decision == "approved", "Customer approval is required before completion.")
        require(db.scalar(select(Report.id).where(Report.booking_id == b.id)),
                "Save the service report before completing this visit.")
    if actor_type == "technician":
        from app.modules.technicians.models import BookingAssignment
        actor = db.scalar(select(BookingAssignment.assigned_by_admin_id).where(
            BookingAssignment.booking_id == b.id, BookingAssignment.technician_id == actor
        ).order_by(BookingAssignment.assigned_at.desc()).limit(1))
    notify(db, actor if actor_type in ("admin", "technician") else None, b.customer_id,
           "Technician assigned" if target == "assigned" else "Service complete",
           "Open your booking for technician details." if target == "assigned" else "Your service report is ready.", b.id)

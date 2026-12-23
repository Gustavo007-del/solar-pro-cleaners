from datetime import timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select

from app.api.dependencies import AppSettings, DatabaseSession
from app.api.rate_limits import rate_limit
from app.modules.admins.audit import record_audit
from app.modules.admins.dependencies import AdminRoute, require_permission
from app.modules.admins.permissions import Permission, AdminRole, enforce_permission
from app.modules.technicians.models import BookingAssignment
from app.modules.technicians.status import AssignmentStatus
from app.modules.technicians.workflow import advance_locked_job, _lock_job
from app.modules.admins.responses import prevent_caching
from app.modules.admins.sessions import AdminContext, lock_authorized_admin
from app.modules.bookings.models import Booking
from app.modules.bookings.repository import lock_booking
from app.modules.bookings.schemas import BookingCreate
from app.modules.bookings.service import create_booking_for_locked_customer, validate_booking_details
from app.modules.customers.dependencies import AuthenticatedCustomer
from app.modules.customers.models import Customer
from app.modules.customers.service import lock_authenticated_session
from app.modules.maintenance import media, schemas as forms, views
from app.modules.maintenance.models import Estimate, Plan, Repair, Report, Subscription, Visit
from app.modules.maintenance.service import (
    AMC, SOLAR, activate, change, enroll, found, generate, latest, log, notify, require, today,
)

router = APIRouter(prefix="/maintenance", dependencies=[Depends(prevent_caching)], tags=["Maintenance"])
admin = APIRouter(prefix="/admin/maintenance", dependencies=[Depends(prevent_caching)],
                  route_class=AdminRoute, tags=["Maintenance administration"])
permission = Permission.SERVICES_MANAGE
Manager = Annotated[AdminContext, Depends(require_permission(permission))]
limited = [rate_limit("booking_create")]


@router.get("")
def overview(db: DatabaseSession, customer: AuthenticatedCustomer, settings: AppSettings):
    return {**views.overview(db, found(db.get(Customer, customer.customer_id))), "media": media.enabled(settings)}


@router.post("/subscriptions", dependencies=limited)
def subscribe(data: forms.Enrollment, db: DatabaseSession, customer: AuthenticatedCustomer):
    with db.begin():
        owner, _, _ = lock_authenticated_session(db, customer)
        return {"id": enroll(db, owner, data.plan_id, data.address).id}


@router.post("/subscriptions/{sid}/request", dependencies=limited)
def request_change(sid: UUID, data: forms.RequestChange, db: DatabaseSession, customer: AuthenticatedCustomer):
    with db.begin():
        lock_authenticated_session(db, customer)
        sub = found(db.scalar(select(Subscription).where(
            Subscription.customer_id == customer.customer_id, Subscription.id == sid).with_for_update()))
        require(sub.status in (("active", "paused", "expired") if data.action == "renew" else ("active", "paused", "pending")))
        require(not db.scalar(select(Subscription.id).where(Subscription.previous_id == sid)))
        sub.request = data.action
        log(db, sub, "Customer request • " + data.action)
        return {"id": sid}


@router.post("/visits/{vid}", dependencies=limited)
def request_visit(vid: UUID, data: forms.Reschedule, db: DatabaseSession, customer: AuthenticatedCustomer):
    with db.begin():
        lock_authenticated_session(db, customer)
        v, s = found(db.execute(select(Visit, Subscription).join(Subscription).where(
            Visit.id == vid, Subscription.customer_id == customer.customer_id).with_for_update()).one_or_none())
        require(s.status == "active" and today(db) <= data.due <= s.ends, "Choose a date within the active plan.")
        if v.booking_id:
            require(lock_booking(db, v.booking_id, customer_id=s.customer_id).status not in ("in_progress", "completed"))
        v.requested_date = data.due
        log(db, s, f"Visit {v.number} requested for {data.due}")
        return {"id": vid}


@router.post("/service", dependencies=limited)
def service(data: forms.ServiceInput, db: DatabaseSession, customer: AuthenticatedCustomer):
    with db.begin():
        owner, _, _ = lock_authenticated_session(db, customer)
        existing = db.scalar(select(Repair.booking_id).join(Booking).where(
            Booking.customer_id == owner.id, Repair.request_key == data.request_key))
        if existing:
            return {"id": existing}
        active = db.scalar(select(Subscription).where(Subscription.customer_id == owner.id,
                           Subscription.status == "active", Subscription.ends >= today(db)))
        booking = create_booking_for_locked_customer(db, owner, BookingCreate(
            service_id=SOLAR, service_date=data.service_date, address=data.address,
            customer_instructions=data.description), internal_name="Solar Service")
        db.add(Repair(booking_id=booking.id, category=data.category, request_key=data.request_key,
                      priority=active.terms["priority"] if active else False,
                      discount=active.terms["discount"] if active else 0))
        return {"id": booking.id}


@router.get("/jobs/{bid}")
def job(bid: UUID, db: DatabaseSession, customer: AuthenticatedCustomer, settings: AppSettings):
    b = found(db.scalar(select(Booking).where(Booking.customer_id == customer.customer_id, Booking.id == bid,
                                              Booking.service_id.in_((SOLAR, AMC)))))
    return {**views.jobs(db, [b])[0], "media": media.enabled(settings)}


@router.post("/jobs/{bid}/decision", dependencies=limited)
def approve(bid: UUID, data: forms.Decision, db: DatabaseSession, customer: AuthenticatedCustomer):
    with db.begin():
        lock_authenticated_session(db, customer)
        b = lock_booking(db, bid, customer_id=customer.customer_id)
        quote = found(latest(db, bid))
        require(b.status == "in_progress" and quote.id == data.estimate_id and quote.decision == "pending")
        quote.decision = data.decision
        return {"id": bid}


@admin.get("")
def dashboard(db: DatabaseSession, manager: Manager, settings: AppSettings,
              section: Literal["solar", "plans", "members", "calendar", "payments", "reports", "customers"] = "members",
              page: int = Query(1, ge=1, le=100000), q: str = Query("", max_length=100),
              status: str = Query("", max_length=24)):
    day = today(db)
    result = dict(today=day, plans=views.plans(db, True), metrics=views.metrics(db, day),
                  media=media.enabled(settings), subscriptions=[], jobs=[], customers=[])
    def window(stmt):
        return stmt.limit(20).offset(20 * (page - 1))
    search = or_(Customer.full_name.icontains(q, autoescape=True), Customer.phone_number.contains(q, autoescape=True))
    if section in ("solar", "reports"):
        stmt = select(Booking).join(Customer, Customer.id == Booking.customer_id).where(search)
        if section == "solar":
            stmt = stmt.join(Repair).where(Booking.service_id == SOLAR).order_by(
                Booking.status.in_(("completed", "cancelled")), Repair.priority.desc())
        else:
            stmt = stmt.where(Booking.service_id.in_((SOLAR, AMC)), Booking.status.in_(
                ("assigned", "in_progress", "completed"))).order_by(Booking.status == "completed")
        if status:
            stmt = stmt.where(Booking.status == status)
        result["jobs"] = views.jobs(db, db.scalars(window(stmt.order_by(Booking.created_at.desc(), Booking.id))).all(), True)
    elif section == "customers":
        result["customers"] = [dict(id=c.id, name=c.full_name, phone=c.phone_number, capacity=c.solar_capacity_kv)
                               for c in db.scalars(window(select(Customer).where(search, Customer.is_active)
                                                          .order_by(Customer.full_name, Customer.id)))]
    elif section != "plans":
        stmt = select(Subscription).where(search)
        if section == "payments":
            stmt = stmt.where(Subscription.starts.is_not(None)).order_by(Subscription.starts.desc())
        if status == "requests":
            stmt = stmt.where(or_(Subscription.request.is_not(None), Subscription.id.in_(
                select(Visit.subscription_id).where(Visit.requested_date.is_not(None)))))
        elif status in ("week", "overdue", "today"):
            condition = {"week": Visit.due.between(day, day + timedelta(days=6)),
                         "overdue": Visit.due < day, "today": Visit.due == day}[status]
            stmt = stmt.where(Subscription.status.in_(("active", "expired")), Subscription.id.in_(
                select(Visit.subscription_id).outerjoin(Booking).where(condition, Booking.completed_at.is_(None))))
        elif status:
            stmt = stmt.where(Subscription.status == status)
        result["subscriptions"] = views.subscriptions(db, window(stmt.order_by(Subscription.created_at.desc(), Subscription.id)), True)
    return result


def audit(db, actor, target, action="amc_updated"):
    record_audit(db, action, actor_id=actor.id, resource_type="maintenance", resource_id=target)
    return {"id": target}


@admin.post("/plans")
def save_plan(data: forms.PlanInput, db: DatabaseSession, manager: Manager):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        plan = found(db.get(Plan, data.id, with_for_update=True)) if data.id else Plan()
        plan.name, plan.terms, plan.published = data.name, data.terms.model_dump(), data.published
        db.add(plan)
        db.flush()
        return audit(db, actor, plan.id)


@admin.post("/subscriptions")
def manual(data: forms.ManualEnrollment, db: DatabaseSession, manager: Manager):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        owner = found(db.get(Customer, data.customer_id, with_for_update=True))
        return audit(db, actor, enroll(db, owner, data.plan_id, data.address, actor.id).id)


def locked(db, sid):
    cid = found(db.scalar(select(Subscription.customer_id).where(Subscription.id == sid)))
    customer = found(db.get(Customer, cid, with_for_update=True))
    return found(db.get(Subscription, sid, with_for_update=True)), customer


@admin.post("/subscriptions/{sid}/activate")
def paid(sid: UUID, data: forms.Activation, db: DatabaseSession, manager: Manager):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        sub, customer = locked(db, sid)
        activate(db, sub, data, actor.id, customer)
        return audit(db, actor, sid)


@admin.post("/subscriptions/{sid}/change")
def update(sid: UUID, data: forms.Change, db: DatabaseSession, manager: Manager):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        sub, customer = locked(db, sid)
        change(db, sub, data, actor.id, customer)
        return audit(db, actor, sid)


@admin.post("/visits/{vid}")
def move_visit(vid: UUID, data: forms.Reschedule, db: DatabaseSession, manager: Manager):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        s, customer = locked(db, found(db.scalar(select(Visit.subscription_id).where(Visit.id == vid))))
        v = found(db.get(Visit, vid, with_for_update=True))
        day = today(db)
        require(s.status == "active" and day <= data.due <= s.ends, "Choose a date within the active plan.")
        validate_booking_details(db, data.due, None)
        if v.booking_id:
            b = lock_booking(db, v.booking_id, customer_id=s.customer_id)
            require(b.status in ("pending", "confirmed", "cancelled"), "Unassign first. Completed visits cannot move.")
            if b.status == "cancelled":
                v.booking_id = None
            else:
                b.service_date = data.due
        v.due, v.requested_date = data.due, None
        generate(db, s, v, customer, day)
        log(db, s, f"Visit {v.number} moved to {data.due}", actor.id)
        notify(db, actor.id, s.customer_id, "Visit rescheduled", f"Your visit is planned for {data.due}.", v.booking_id)
        return audit(db, actor, vid)


@admin.get("/jobs/{bid}")
def job_detail(bid: UUID, db: DatabaseSession, manager: Manager, settings: AppSettings):
    booking = found(db.scalar(select(Booking).where(Booking.id == bid, Booking.service_id.in_((SOLAR, AMC)))))
    return {**views.jobs(db, [booking], True)[0], "media": media.enabled(settings)}


@admin.post("/jobs/{bid}/progress")
def progress(bid: UUID, data: forms.Progress, db: DatabaseSession, manager: Manager):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        enforce_permission(AdminRole(actor.role), Permission.TECHNICIAN_ASSIGNMENTS_MANAGE)
        tid = found(db.scalar(select(BookingAssignment.technician_id).where(
            BookingAssignment.id == data.assignment_id, BookingAssignment.booking_id == bid)))
        b, technician, assignment = _lock_job(db, tid, data.assignment_id)
        require(b.service_id in (AMC, SOLAR))
        previous = b.status
        if data.action == "start" and assignment.assignment_status == AssignmentStatus.ASSIGNED:
            advance_locked_job(db, b, technician, assignment, AssignmentStatus.ACCEPTED, admin_id=actor.id)
        target = AssignmentStatus.IN_PROGRESS if data.action == "start" else AssignmentStatus.COMPLETED
        advance_locked_job(db, b, technician, assignment, target, admin_id=actor.id)
        record_audit(db, "booking_status_changed", actor_id=actor.id, resource_type="booking",
                     resource_id=b.id, previous_status=previous, new_status=b.status)
        return {"id": bid}


@admin.post("/jobs/{bid}/estimate")
def estimate(bid: UUID, data: forms.Quote, db: DatabaseSession, manager: Manager):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        b = lock_booking(db, bid, customer_id=None)
        repair = found(db.scalar(select(Repair).where(Repair.booking_id == bid)))
        prior = latest(db, bid)
        require(b.status == "in_progress" and (not prior or prior.decision == "declined"),
                "Start the inspection first. Only declined estimates may be replaced.")
        total = data.inspection + data.parts + data.labour - data.labour * repair.discount // 100
        db.add(Estimate(booking_id=bid, **data.model_dump(), total=total, decision="pending"))
        notify(db, actor.id, b.customer_id, "Service estimate ready", "Please review the estimate before repairs.", bid)
        return audit(db, actor, bid, "service_estimated")


@admin.post("/jobs/{bid}/report")
def report(bid: UUID, data: forms.ReportInput, db: DatabaseSession, manager: Manager):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        b = lock_booking(db, bid, customer_id=None)
        require(b.service_id in (SOLAR, AMC) and b.status == "in_progress")
        quote = latest(db, bid)
        if b.service_id == SOLAR:
            require(quote and quote.decision == "approved", "Wait for customer approval.")
        require(data.final_charge <= (quote.total if quote else 0), "Charge exceeds the approved amount.")
        item = db.scalar(select(Report).where(Report.booking_id == bid)) or Report(booking_id=bid)
        item.summary, item.final_charge = data.summary, data.final_charge
        db.add(item)
        return audit(db, actor, bid, "service_reported")


@router.post("/jobs/{bid}/photo", dependencies=limited)
def customer_photo(bid: UUID, data: forms.Photo, db: DatabaseSession, customer: AuthenticatedCustomer, settings: AppSettings):
    with db.begin():
        lock_authenticated_session(db, customer)
        b = lock_booking(db, bid, customer_id=customer.customer_id)
        require(b.service_id == SOLAR and data.kind == "issue")
        return media.upload(db, settings, b, data)


@admin.post("/jobs/{bid}/photo")
def admin_photo(bid: UUID, data: forms.Photo, db: DatabaseSession, manager: Manager, settings: AppSettings):
    with db.begin():
        actor = lock_authorized_admin(db, manager, permission)
        b = lock_booking(db, bid, customer_id=None)
        require(b.service_id in (AMC, SOLAR) and data.kind != "issue")
        audit(db, actor, bid, "service_photo_added")
        return media.upload(db, settings, b, data)


@admin.get("/photos/{pid}")
def admin_view(pid: UUID, db: DatabaseSession, manager: Manager, settings: AppSettings):
    return media.link(db, settings, pid)


@router.get("/photos/{pid}")
def customer_view(pid: UUID, db: DatabaseSession, customer: AuthenticatedCustomer, settings: AppSettings):
    return media.link(db, settings, pid, customer.customer_id)

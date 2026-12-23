from datetime import timedelta

from sqlalchemy import func, select, or_

from app.modules.admins.reporting_dates import business_zone, utc_day_start
from app.modules.bookings.models import Booking
from app.modules.customers.models import Customer
from app.modules.maintenance.models import Attachment, Estimate, History, Payment, Plan, Repair, Report, Subscription, Visit
from app.modules.maintenance.service import SOLAR, today
from app.modules.technicians.models import BookingAssignment


def plans(db, admin=False):
    stmt = select(Plan).order_by(Plan.terms["price"].as_integer())
    return [dict(id=p.id, name=p.name, terms=p.terms, published=p.published)
            for p in db.scalars(stmt if admin else stmt.where(Plan.published))]


def jobs(db, bookings, admin=False):
    ids = [b.id for b in bookings]
    if not ids:
        return []
    active = dict(db.execute(select(BookingAssignment.booking_id, BookingAssignment.id).where(
        BookingAssignment.booking_id.in_(ids), BookingAssignment.ended_at.is_(None))).all()) if admin else {}
    repairs = {r.booking_id: r for r in db.scalars(select(Repair).where(Repair.booking_id.in_(ids)))}
    quotes = {q.booking_id: q for q in db.scalars(select(Estimate).where(Estimate.booking_id.in_(ids))
                                                  .order_by(Estimate.created_at, Estimate.id))}
    reports = {r.booking_id: r for r in db.scalars(select(Report).where(Report.booking_id.in_(ids)))}
    photos = {}
    for photo in db.scalars(select(Attachment).where(Attachment.booking_id.in_(ids))):
        photos.setdefault(photo.booking_id, []).append(dict(id=photo.id, kind=photo.kind))
    result = []
    for b in bookings:
        repair, quote, report = repairs.get(b.id), quotes.get(b.id), reports.get(b.id)
        result.append(dict(
            id=b.id, reference=b.booking_reference, name=b.customer_name_snapshot, status=b.status,
            **({"assignment_id": active.get(b.id)} if admin else {}),
            service=b.service_name_snapshot, date=b.service_date, description=b.customer_instructions,
            category=repair.category if repair else None, discount=repair.discount if repair else 0,
            priority=repair.priority if repair else False, photos=photos.get(b.id, []),
            estimate=dict(id=quote.id, findings=quote.findings, inspection=quote.inspection, labour=quote.labour,
                          parts=quote.parts, total=quote.total, decision=quote.decision) if quote else None,
            report=dict(summary=report.summary, final_charge=report.final_charge, date=report.updated_at)
            if report and (admin or b.status == "completed") else None,
        ))
    return result


def subscriptions(db, stmt, admin=False):
    rows = db.execute(stmt.add_columns(Customer, Payment).join(Customer, Customer.id == Subscription.customer_id)
                      .outerjoin(Payment, Payment.subscription_id == Subscription.id)).all()
    ids = [s.id for s, _, _ in rows]
    if not ids:
        return []
    visits, events = {}, {}
    for v, b in db.execute(select(Visit, Booking).outerjoin(Booking, Visit.booking_id == Booking.id)
                           .where(Visit.subscription_id.in_(ids)).order_by(Visit.due, Visit.number)):
        visits.setdefault(v.subscription_id, []).append(dict(
            id=v.id, due=v.due, number=v.number, inspection=v.inspection, booking_id=v.booking_id,
            status=b.status if b else "planned", requested_date=v.requested_date,
            service_date=b.service_date if b else None, completed_at=b.completed_at if b else None,
        ))
    for h in db.scalars(select(History).where(History.subscription_id.in_(ids)).order_by(History.created_at.desc())):
        events.setdefault(h.subscription_id, []).append(dict(event=h.event, at=h.created_at))
    result = []
    for s, c, payment in rows:
        calendar = visits.get(s.id, [])
        done = [v for v in calendar if v["status"] == "completed"]
        result.append(dict(
            id=s.id, name=c.full_name, terms=s.terms, price=s.price, status=s.status, request=s.request,
            starts=s.starts, ends=s.ends, address=s.address, visits=calendar, history=events.get(s.id, []),
            completed=len(done), checked=sum(v["inspection"] for v in done),
            payment=dict(amount=payment.amount, receipt=payment.receipt, method=payment.method,
                         paid_at=payment.created_at, reference=payment.reference if admin else None) if payment else None,
            **(dict(customer_id=c.id, phone=c.phone_number) if admin else {}),
        ))
    return result


def overview(db, customer):
    day = today(db)
    subs = subscriptions(db, select(Subscription).where(Subscription.customer_id == customer.id)
                         .order_by(Subscription.created_at.desc()).limit(12))
    own = Booking.customer_id == customer.id
    cleaned = db.scalar(select(func.max(Booking.completed_at)).where(own, Booking.service_id != SOLAR,
                                                                     Booking.status == "completed"))
    inspected = db.scalar(select(func.max(Booking.completed_at)).outerjoin(Visit, Visit.booking_id == Booking.id)
                          .where(own, Booking.status == "completed", or_(Visit.inspection, Booking.service_id == SOLAR)))
    issue = db.scalar(select(Repair.id).join(Booking, Booking.id == Repair.booking_id)
                      .where(own, Repair.category == "inverter", Booking.status.not_in(("completed", "cancelled"))).limit(1))
    return dict(today=day, plans=plans(db), subscriptions=subs, last_cleaned=cleaned, last_inspection=inspected,
                inverter_issue=bool(issue), capacity=customer.solar_capacity_kv)


def metrics(db, day):
    zone = business_zone(db)
    month = utc_day_start(day.replace(day=1), zone)
    year = utc_day_start(day.replace(day=1, month=1), zone)
    active, expiring, ended, renewed = db.execute(select(
        func.count().filter(Subscription.status == "active"),
        func.count().filter(Subscription.status.in_(("active", "paused")),
                            Subscription.ends.between(day, day + timedelta(days=30))),
        func.count().filter(Subscription.status == "expired"),
        func.count().filter(Subscription.previous_id.is_not(None), Subscription.starts.is_not(None)),
    )).one()
    sales, revenue = db.execute(select(func.count().filter(Payment.created_at >= month),
                                       func.sum(Payment.amount)).where(Payment.created_at >= year)).one()
    due, week, overdue = db.execute(select(
        func.count().filter(Visit.due == day),
        func.count().filter(Visit.due.between(day, day + timedelta(days=6))),
        func.count().filter(Visit.due < day),
    ).select_from(Visit).join(Subscription, Subscription.id == Visit.subscription_id)
        .outerjoin(Booking, Booking.id == Visit.booking_id).where(
            Subscription.status.in_(("active", "expired")), Booking.completed_at.is_(None))).one()
    return dict(active=active, expiring=expiring, sales=sales, revenue=revenue or 0, due=due, week=week,
                overdue=overdue, renewal=round(100 * renewed / ended) if ended else None)

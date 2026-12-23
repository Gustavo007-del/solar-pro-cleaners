"""Run in the existing notification worker. All side effects commit with their source row."""
from datetime import timedelta

from sqlalchemy import select

from app.modules.bookings.models import Booking
from app.modules.customers.models import Customer
from app.modules.maintenance.models import Subscription, Visit
from app.modules.maintenance.service import generate, log, notify, today


def run_maintenance(db, limit=50, day=None):
    with db.begin():
        day = day or today(db)
        expiring = db.scalars(select(Subscription).where(
            Subscription.status.in_(("active", "paused")), Subscription.ends < day
        ).order_by(Subscription.ends).limit(limit).with_for_update(skip_locked=True)).all()
        for sub in expiring:
            sub.status = "expired"
            log(db, sub, "Expired")
            notify(db, sub.admin_id, sub.customer_id, "Care plan expired", "Request renewal in My Plan.")
        rows = db.execute(select(Subscription, Visit, Customer)
                          .join(Visit, Visit.subscription_id == Subscription.id)
                          .join(Customer, Customer.id == Subscription.customer_id).where(
                              Subscription.status == "active", Subscription.ends >= day, Customer.is_active,
                              Visit.booking_id.is_(None), Visit.due <= day + timedelta(days=7)
                          ).order_by(Visit.due).limit(limit).with_for_update(skip_locked=True)).all()
        for sub, visit, customer in rows:
            generate(db, sub, visit, customer, day)
        for sub in db.scalars(select(Subscription).where(
            Subscription.status.in_(("active", "paused")),
            Subscription.ends.in_([day + timedelta(days=n) for n in (30, 7)])
        )):
            notify(db, sub.admin_id, sub.customer_id, "Plan renewal reminder",
                   f"Your plan ends on {sub.ends}. Request renewal in My Plan.", key=f"{sub.id}/{sub.ends}/{day}")
        for sub, visit, booking in db.execute(select(Subscription, Visit, Booking)
                .join(Visit, Visit.subscription_id == Subscription.id).join(Booking, Booking.id == Visit.booking_id)
                .where(Subscription.status == "active", Booking.status.in_(("pending", "confirmed", "assigned")),
                       Booking.service_date.in_([day + timedelta(days=n) for n in (3, 1)]))):
            notify(db, sub.admin_id, sub.customer_id, "Upcoming maintenance",
                   f"Your planned visit is on {booking.service_date}. Check the booking for confirmation.",
                   booking.id, key=f"{visit.id}/{booking.service_date}/{day}")
        return len(rows)

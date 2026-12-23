from datetime import date
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Record(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __abstract__ = True


class Plan(Record):
    __tablename__ = "amc_plans"
    name: Mapped[str] = mapped_column(unique=True)
    terms: Mapped[dict] = mapped_column(JSONB)
    published: Mapped[bool]


class Subscription(Record):
    __tablename__ = "amc_subscriptions"
    __table_args__ = (
        Index("uq_amc_live", "customer_id", unique=True, postgresql_where=text("status IN ('pending','active','paused')")),
        Index("ix_amc_expiry", "status", "ends"),
        CheckConstraint("status IN ('pending','active','paused','expired','cancelled')", name="state"),
    )
    customer_id: Mapped[UUID] = mapped_column(ForeignKey("customers.id"), index=True)
    plan_id: Mapped[UUID] = mapped_column(ForeignKey("amc_plans.id"))
    previous_id: Mapped[UUID | None] = mapped_column(ForeignKey("amc_subscriptions.id"), unique=True)
    terms: Mapped[dict] = mapped_column(JSONB)
    status: Mapped[str]
    price: Mapped[int]
    starts: Mapped[date | None]
    ends: Mapped[date | None]
    address: Mapped[str | None]
    admin_id: Mapped[UUID | None] = mapped_column(ForeignKey("admin_users.id"))
    request: Mapped[str | None]


class Payment(Record):
    __tablename__ = "amc_payments"
    subscription_id: Mapped[UUID] = mapped_column(ForeignKey("amc_subscriptions.id"), unique=True)
    amount: Mapped[int]
    method: Mapped[str]
    reference: Mapped[str | None]
    receipt: Mapped[str] = mapped_column(unique=True)


class Visit(Record):
    __tablename__ = "amc_scheduled_visits"
    __table_args__ = (UniqueConstraint("subscription_id", "number"), Index("ix_amc_due", "due", "booking_id"))
    subscription_id: Mapped[UUID] = mapped_column(ForeignKey("amc_subscriptions.id"))
    number: Mapped[int]
    due: Mapped[date]
    inspection: Mapped[bool]
    booking_id: Mapped[UUID | None] = mapped_column(ForeignKey("bookings.id"), unique=True)
    requested_date: Mapped[date | None]


class History(Record):
    __tablename__ = "amc_subscription_history"
    subscription_id: Mapped[UUID] = mapped_column(ForeignKey("amc_subscriptions.id"), index=True)
    admin_id: Mapped[UUID | None] = mapped_column(ForeignKey("admin_users.id"))
    event: Mapped[str]


class Repair(Record):
    __tablename__ = "service_requests"
    booking_id: Mapped[UUID] = mapped_column(ForeignKey("bookings.id"), unique=True)
    category: Mapped[str]
    priority: Mapped[bool]
    discount: Mapped[int]
    request_key: Mapped[UUID] = mapped_column(unique=True)


class Estimate(Record):
    __tablename__ = "service_estimates"
    booking_id: Mapped[UUID] = mapped_column(ForeignKey("bookings.id"), index=True)
    findings: Mapped[str]
    inspection: Mapped[int]
    labour: Mapped[int]
    parts: Mapped[int]
    total: Mapped[int]
    decision: Mapped[str]


class Report(Record):
    __tablename__ = "service_reports"
    booking_id: Mapped[UUID] = mapped_column(ForeignKey("bookings.id"), unique=True)
    summary: Mapped[str]
    final_charge: Mapped[int]


class Attachment(Record):
    __tablename__ = "service_attachments"
    booking_id: Mapped[UUID] = mapped_column(ForeignKey("bookings.id"), index=True)
    kind: Mapped[str]
    storage_key: Mapped[str] = mapped_column(unique=True)

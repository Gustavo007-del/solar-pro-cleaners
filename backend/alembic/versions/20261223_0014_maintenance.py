"""Private maintenance services, annual plans, calendar and work records."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from uuid import uuid4

revision = "20261223_0014"
down_revision = "20261120_0013"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE TABLE amc_plans (
    name VARCHAR NOT NULL,
    terms JSONB NOT NULL,
    published BOOLEAN NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_amc_plans PRIMARY KEY (id),
    CONSTRAINT uq_amc_plans_name UNIQUE (name)
)""")
    op.execute("""CREATE TABLE amc_subscriptions (
    customer_id UUID NOT NULL,
    plan_id UUID NOT NULL,
    previous_id UUID,
    terms JSONB NOT NULL,
    status VARCHAR NOT NULL,
    price INTEGER NOT NULL,
    starts DATE,
    ends DATE,
    address VARCHAR,
    admin_id UUID,
    request VARCHAR,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_amc_subscriptions PRIMARY KEY (id),
    CONSTRAINT ck_amc_subscriptions_state CHECK (status IN ('pending','active','paused','expired','cancelled')),
    CONSTRAINT fk_amc_subscriptions_customer_id_customers FOREIGN KEY(customer_id) REFERENCES customers (id),
    CONSTRAINT fk_amc_subscriptions_plan_id_amc_plans FOREIGN KEY(plan_id) REFERENCES amc_plans (id),
    CONSTRAINT uq_amc_subscriptions_previous_id UNIQUE (previous_id),
    CONSTRAINT fk_amc_subscriptions_previous_id_amc_subscriptions FOREIGN KEY(previous_id) REFERENCES amc_subscriptions (id),
    CONSTRAINT fk_amc_subscriptions_admin_id_admin_users FOREIGN KEY(admin_id) REFERENCES admin_users (id)
)""")
    op.execute("""CREATE INDEX ix_amc_expiry ON amc_subscriptions (status, ends)""")
    op.execute("""CREATE UNIQUE INDEX uq_amc_live ON amc_subscriptions (customer_id) WHERE status IN ('pending','active','paused')""")
    op.execute("""CREATE INDEX ix_amc_subscriptions_customer_id ON amc_subscriptions (customer_id)""")
    op.execute("""CREATE TABLE amc_payments (
    subscription_id UUID NOT NULL,
    amount INTEGER NOT NULL,
    method VARCHAR NOT NULL,
    reference VARCHAR,
    receipt VARCHAR NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_amc_payments PRIMARY KEY (id),
    CONSTRAINT uq_amc_payments_subscription_id UNIQUE (subscription_id),
    CONSTRAINT fk_amc_payments_subscription_id_amc_subscriptions FOREIGN KEY(subscription_id) REFERENCES amc_subscriptions (id),
    CONSTRAINT uq_amc_payments_receipt UNIQUE (receipt)
)""")
    op.execute("""CREATE TABLE amc_scheduled_visits (
    subscription_id UUID NOT NULL,
    number INTEGER NOT NULL,
    due DATE NOT NULL,
    inspection BOOLEAN NOT NULL,
    booking_id UUID,
    requested_date DATE,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_amc_scheduled_visits PRIMARY KEY (id),
    CONSTRAINT uq_amc_scheduled_visits_subscription_id UNIQUE (subscription_id, number),
    CONSTRAINT fk_amc_scheduled_visits_subscription_id_amc_subscriptions FOREIGN KEY(subscription_id) REFERENCES amc_subscriptions (id),
    CONSTRAINT uq_amc_scheduled_visits_booking_id UNIQUE (booking_id),
    CONSTRAINT fk_amc_scheduled_visits_booking_id_bookings FOREIGN KEY(booking_id) REFERENCES bookings (id)
)""")
    op.execute("""CREATE INDEX ix_amc_due ON amc_scheduled_visits (due, booking_id)""")
    op.execute("""CREATE TABLE amc_subscription_history (
    subscription_id UUID NOT NULL,
    admin_id UUID,
    event VARCHAR NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_amc_subscription_history PRIMARY KEY (id),
    CONSTRAINT fk_amc_subscription_history_subscription_id_amc_subscriptions FOREIGN KEY(subscription_id) REFERENCES amc_subscriptions (id),
    CONSTRAINT fk_amc_subscription_history_admin_id_admin_users FOREIGN KEY(admin_id) REFERENCES admin_users (id)
)""")
    op.execute("""CREATE INDEX ix_amc_subscription_history_subscription_id ON amc_subscription_history (subscription_id)""")
    op.execute("""CREATE TABLE service_attachments (
    booking_id UUID NOT NULL,
    kind VARCHAR NOT NULL,
    storage_key VARCHAR NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_service_attachments PRIMARY KEY (id),
    CONSTRAINT fk_service_attachments_booking_id_bookings FOREIGN KEY(booking_id) REFERENCES bookings (id),
    CONSTRAINT uq_service_attachments_storage_key UNIQUE (storage_key)
)""")
    op.execute("""CREATE INDEX ix_service_attachments_booking_id ON service_attachments (booking_id)""")
    op.execute("""CREATE TABLE service_estimates (
    booking_id UUID NOT NULL,
    findings VARCHAR NOT NULL,
    inspection INTEGER NOT NULL,
    labour INTEGER NOT NULL,
    parts INTEGER NOT NULL,
    total INTEGER NOT NULL,
    decision VARCHAR NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_service_estimates PRIMARY KEY (id),
    CONSTRAINT fk_service_estimates_booking_id_bookings FOREIGN KEY(booking_id) REFERENCES bookings (id)
)""")
    op.execute("""CREATE INDEX ix_service_estimates_booking_id ON service_estimates (booking_id)""")
    op.execute("""CREATE TABLE service_reports (
    booking_id UUID NOT NULL,
    summary VARCHAR NOT NULL,
    final_charge INTEGER NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_service_reports PRIMARY KEY (id),
    CONSTRAINT uq_service_reports_booking_id UNIQUE (booking_id),
    CONSTRAINT fk_service_reports_booking_id_bookings FOREIGN KEY(booking_id) REFERENCES bookings (id)
)""")
    op.execute("""CREATE TABLE service_requests (
    booking_id UUID NOT NULL,
    category VARCHAR NOT NULL,
    priority BOOLEAN NOT NULL,
    discount INTEGER NOT NULL,
    request_key UUID NOT NULL,
    id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_service_requests PRIMARY KEY (id),
    CONSTRAINT uq_service_requests_booking_id UNIQUE (booking_id),
    CONSTRAINT fk_service_requests_booking_id_bookings FOREIGN KEY(booking_id) REFERENCES bookings (id),
    CONSTRAINT uq_service_requests_request_key UNIQUE (request_key)
)""")
    for table in ("amc_plans", "amc_subscriptions", "amc_payments", "amc_scheduled_visits",
                  "amc_subscription_history", "service_requests", "service_estimates", "service_reports",
                  "service_attachments"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON {table} FROM PUBLIC")
        for role in ("anon", "authenticated"):
            op.execute(f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') "
                       f"THEN REVOKE ALL ON {table} FROM {role}; END IF; END $$")

    # Internal booking types stay out of the public one-off cleaning catalogue.
    op.execute("""INSERT INTO services (id, name, slug, short_description, description, is_active)
        VALUES ('621a2071-c190-445b-a2af-c28857b90001','Solar Service','solar-repair-internal',
            'Inspection and repairs','Inspect, estimate and repair after approval.',false),
            ('621a2071-c190-445b-a2af-c28857b90002','AMC Cleaning','amc-visit-internal',
            'Plan visit','Included cleaning and scheduled system checks.',false)""")
    plans = sa.table("amc_plans", sa.column("id", sa.Uuid), sa.column("name", sa.String),
                     sa.column("terms", JSONB), sa.column("published", sa.Boolean))
    for name, price, visits, checks, discount in [
        ("Essential", 1999, 4, 1, 0), ("Plus", 3499, 6, 2, 10), ("Premium", 5999, 12, 4, 20)
    ]:
        op.bulk_insert(plans, [dict(id=uuid4(), name=name, published=False, terms=dict(
            price=price, capacities={}, visits=visits, checks=checks, discount=discount,
            priority=bool(discount), wiring=bool(discount), benefits=[],
        ))])


def downgrade():
    raise RuntimeError("Preserve maintenance contracts, payment records and service history. Roll back the application only.")

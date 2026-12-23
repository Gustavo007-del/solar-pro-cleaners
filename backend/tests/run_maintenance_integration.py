"""Run from backend with TEST_POSTGRES_URL pointing only to disposable local PostgreSQL."""
import os
from concurrent.futures import ThreadPoolExecutor
from base64 import b64encode
from io import BytesIO
from unittest.mock import patch
from PIL import Image
from datetime import UTC, date, datetime, timedelta
from secrets import token_urlsafe
from urllib.parse import urlsplit, urlunsplit
from uuid import UUID, uuid4

import psycopg
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from psycopg import sql
from sqlalchemy import func, select


def exercise(database_url: str):
    from app.core.config import Settings, get_settings

    os.environ.update(
        APP_ENVIRONMENT="development", DATABASE_URL=database_url, MIGRATION_DATABASE_URL=database_url,
        DB_CONNECTION_MODE="direct", JWT_SIGNING_SECRET=token_urlsafe(48), ADMIN_JWT_SIGNING_SECRET=token_urlsafe(48),
        RATE_LIMIT_SECRET=token_urlsafe(48), LOG_LEVEL="CRITICAL",
    )
    get_settings.cache_clear()
    command.upgrade(Config("alembic.ini"), "head")

    from app.core.database import create_database
    from app.main import create_app
    from app.modules.admins.credentials import AdminIdentity, issue_access
    from app.modules.admins.models import AdminSession, AdminUser

    from app.modules.bookings.models import Booking
    from app.modules.bookings.transitions import transition_locked_booking
    from app.modules.bookings.status import BookingStatus
    from app.modules.maintenance.service import calendar
    from app.modules.maintenance.scheduler import run_maintenance
    from app.modules.maintenance.models import Visit
    from app.modules.technicians.models import Technician, BookingAssignment
    from app.modules.notifications.models import NotificationCampaign
    settings = Settings(_env_file=None, private_media_origin="https://storage.invalid",
                        private_media_key=token_urlsafe(32), private_media_bucket="test-photos")
    database = create_database(settings)
    now = datetime.now(UTC)
    expires = now + timedelta(hours=1)
    prefix = "/api/v1"
    def headers(token):
        return {"Authorization": f"Bearer {token}"}

    def admin(role):
        with database.sessions.begin() as db:
            person = AdminUser(role=role, full_name=f"Test {role}", email=f"{role}@example.com", password_hash="unused")
            db.add(person)
            db.flush()
            session = AdminSession(admin_user_id=person.id, transport="token", family_id=uuid4(),
                                   refresh_token_hash=uuid4().hex * 2, expires_at=expires)
            db.add(session)
            db.flush()
            token, _ = issue_access(settings, AdminIdentity(person.id, session.id), now, expires)
        return headers(token)

    def call(client, method, endpoint, expected, *, auth=None, **kwargs):
        response = client.request(method, prefix + endpoint, headers=auth, **kwargs)
        assert response.status_code == expected, (method, endpoint, response.status_code, response.text)
        return response.json() if response.content else None

    def customer(client, name, phone):
        result = call(client, "POST", "/customers/register", 201, json={
            "full_name": name, "phone_number": phone, "installation_credential": token_urlsafe(32),
        })
        return result["customer"]["id"], headers(result["tokens"]["access_token"])


    try:
        assert calendar(date(2028, 1, 31), 12, 4)[1] == (date(2028, 2, 29), False)
        owner, staff = admin("owner"), admin("staff")
        with TestClient(create_app(settings)) as client:
            cid, user = customer(client, "Test customer", "9000000012")
            _, other = customer(client, "Other customer", "9000000013")

            def api(path="", body=None, auth=user, expected=200):
                return call(client, "GET" if body is None else "POST", "/maintenance" + path,
                            expected, auth=auth, json=body)

            def manage(path="", body=None, expected=200):
                return call(client, "GET" if body is None else "POST", "/admin/maintenance" + path,
                            expected, auth=owner, json=body)

            call(client, "GET", "/admin/maintenance", 403, auth=staff)
            plan = manage()["plans"][1]
            assert not api()["plans"]
            manage("/plans", {**plan, "published": True})
            sub = api("/subscriptions", {"plan_id": plan["id"]})["id"]
            endpoint = "/subscriptions/" + sub
            api(endpoint + "/request", {"action": "cancel"}, other, 404)
            manage(endpoint + "/activate", {"method": "cash", "discount": 99})
            manage(endpoint + "/activate", {"method": "cash"}, 409)
            state = api()["subscriptions"][0]
            assert state["payment"]["amount"] == 3400
            assert [v["number"] for v in state["visits"] if v["inspection"]] == [1, 4]
            assert state["visits"][0]["booking_id"]
            assert manage("?section=calendar&status=today")["metrics"]["due"] == 1
            second = state["visits"][1]
            day = date.fromisoformat(second["due"])

            def worker(_):
                with database.sessions() as session:
                    return run_maintenance(session, day=day - timedelta(days=7))

            with ThreadPoolExecutor(max_workers=2) as workers:
                assert sum(workers.map(worker, [1, 2])) == 1
            with database.sessions() as db:
                for offset in (7, 7, 3, 3, 1, 1):
                    run_maintenance(db, day=day - timedelta(days=offset))
                assert db.scalar(select(func.count(Visit.booking_id))) == 2
                assert db.scalar(select(func.count(NotificationCampaign.id))) == 3
            proposed = {"due": (day + timedelta(days=2)).isoformat()}
            visit_endpoint = "/visits/" + second["id"]
            api(visit_endpoint, proposed, other, 404)
            api(visit_endpoint, proposed)
            assert manage("?section=calendar&status=requests")["subscriptions"][0]["id"] == sub
            manage(visit_endpoint, proposed)
            assert api()["subscriptions"][0]["visits"][1]["service_date"] == proposed["due"]
            print("PASS: RBAC, unpublished plans, calendar, payment, idempotent scheduling and reminders")

            payload = {"category": "inverter", "description": "No output", "request_key": str(uuid4())}
            bid = api("/service", payload)["id"]
            path = "/jobs/" + bid
            assert api("/service", payload)["id"] == bid
            api(path, auth=other, expected=404)
            assert api()["inverter_issue"]
            assert manage("?section=solar")["jobs"][0]["discount"] == 10

            with patch("app.modules.maintenance.media.storage") as store:
                image = BytesIO()
                Image.new("RGB", (16, 16)).save(image, "JPEG")
                photo = api(path + "/photo", dict(kind="issue", data=b64encode(image.getvalue()).decode()))
                store.return_value = {"signedURL": "/object/sign/test"}
                api("/photos/" + photo["id"], auth=other, expected=404)
                assert api("/photos/" + photo["id"])["url"].endswith("/object/sign/test")
                assert store.call_count == 2

            def assign(booking_id):
                with database.sessions.begin() as db:
                    b = db.get(Booking, UUID(booking_id), with_for_update=True)
                    actor = db.scalar(select(AdminUser.id).where(AdminUser.role == "owner"))
                    tech = db.scalar(select(Technician))
                    if not tech:
                        tech = Technician(full_name="Test tech", primary_phone="+919000000035")
                        db.add(tech)
                        db.flush()
                    for step in ("confirmed", "assigned"):
                        transition_locked_booking(db, b, BookingStatus(step), now, actor_type="admin",
                                                  actor_id=actor, assignment_workflow=True)
                    row = BookingAssignment(booking_id=b.id, technician_id=tech.id, assigned_by_admin_id=actor,
                                            service_date=day, assignment_status="assigned", assigned_at=now)
                    db.add(row)
                    db.flush()
                    return str(row.id)

            assigned = assign(bid)
            assert manage(path)["assignment_id"] == assigned
            manage(path + "/progress", dict(assignment_id=assigned, action="start"))
            manage(path + "/progress", dict(assignment_id=assigned, action="complete"), 409)
            manage(path + "/estimate", dict(inspection=50, labour=1000, parts=100, findings="Replace cable"))
            quote = api(path)["estimate"]
            assert quote["total"] == 1050
            report = dict(summary="Repaired cable", final_charge=1050)
            manage(path + "/report", report, 409)
            decision = dict(estimate_id=quote["id"], decision="approved")
            api(path + "/decision", decision, other, 404)
            api(path + "/decision", decision)
            manage(path + "/report", {**report, "final_charge": 1051}, 409)
            manage(path + "/report", report)
            manage(path + "/progress", dict(assignment_id=assigned, action="complete"))
            assert api(path)["report"]["summary"] == report["summary"]
            assert not api()["inverter_issue"]
            first_id = state["visits"][0]["booking_id"]
            assigned = assign(first_id)
            visit_path = "/jobs/" + first_id
            manage(visit_path + "/progress", dict(assignment_id=assigned, action="start"))
            manage(visit_path + "/report", dict(summary="Cleaned and checked", final_charge=0))
            manage(visit_path + "/progress", dict(assignment_id=assigned, action="complete"))
            assert api()["subscriptions"][0]["checked"] == 1
            assert api()["subscriptions"][0]["completed"] == 1
            manage(endpoint + "/change", {"action": "pause"})
            manage(endpoint + "/change", {"action": "resume"})
            with database.sessions() as db:
                run_maintenance(db, day=date.fromisoformat(state["ends"]) + timedelta(days=1))
            manage(endpoint + "/change", {"action": "renew"})
            assert api()["subscriptions"][0]["status"] == "pending"
            print("PASS: repairs, ownership, approval, labour discount, reporting, pause and renewal")
    finally:
        database.engine.dispose()


def main():
    url = os.environ.get("TEST_POSTGRES_URL", "")
    parsed = urlsplit(url)
    if parsed.scheme not in {"postgres", "postgresql"} or parsed.hostname not in {"127.0.0.1", "::1", "localhost"}:
        raise SystemExit("TEST_POSTGRES_URL must point to a local disposable PostgreSQL cluster.")
    name = "solar_care_test_" + uuid4().hex[:12]
    with psycopg.connect(url, autocommit=True) as db:
        db.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        try:
            exercise(urlunsplit(parsed._replace(path=f"/{name}")))
        finally:
            db.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))


if __name__ == "__main__":
    main()

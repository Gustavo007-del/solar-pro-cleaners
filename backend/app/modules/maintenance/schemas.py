from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from app.modules.bookings.schemas import BookingAddressInput, CalendarDate, Note
from app.modules.locations.validators import AddressLine
from app.schemas.catalogue import ConfigInput

Money = Annotated[int, Field(strict=True, ge=0, le=10_000_000)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class Terms(ConfigInput):
    price: Money
    capacities: dict[Literal["3", "4", "5", "7", "10"], Money] = Field(default_factory=dict)
    visits: Literal[1, 2, 3, 4, 6, 12]
    checks: int = Field(ge=1, le=12)
    discount: int = Field(ge=0, le=100)
    priority: bool
    wiring: bool
    benefits: list[Label] = Field(default_factory=list, max_length=12)

    @model_validator(mode="after")
    def check_frequency(self):
        if self.checks > self.visits:
            raise ValueError("Checks must fit within the cleaning visits.")
        return self


class PlanInput(ConfigInput):
    id: UUID | None = None
    name: Label
    terms: Terms
    published: bool


class Enrollment(ConfigInput):
    plan_id: UUID
    address: AddressLine | None = None


class ManualEnrollment(Enrollment):
    customer_id: UUID


class Activation(ConfigInput):
    method: Literal["cash", "upi", "bank_transfer"]
    reference: Label | None = None
    discount: Money = 0
    address: AddressLine | None = None

    @model_validator(mode="after")
    def reference_required(self):
        if self.method != "cash" and not self.reference:
            raise ValueError("Enter a payment reference.")
        return self


class Change(ConfigInput):
    action: Literal["pause", "resume", "extend", "cancel", "renew", "dismiss"]
    days: int = Field(default=30, ge=1, le=366)


class RequestChange(ConfigInput):
    action: Literal["renew", "cancel"]


class Reschedule(ConfigInput):
    due: CalendarDate


class ServiceInput(ConfigInput):
    request_key: UUID
    category: Literal["damage", "generation", "inverter", "battery", "wiring", "inspection",
                      "maintenance", "technical", "complaint"]
    description: Note
    service_date: CalendarDate | None = None
    address: BookingAddressInput | None = None


class Quote(ConfigInput):
    findings: Note
    inspection: Money
    labour: Money
    parts: Money


class Decision(ConfigInput):
    estimate_id: UUID
    decision: Literal["approved", "declined"]


class Progress(ConfigInput):
    assignment_id: UUID
    action: Literal["start", "complete"]


class ReportInput(ConfigInput):
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]
    final_charge: Money


class Photo(ConfigInput):
    kind: Literal["issue", "before", "after"]
    data: str = Field(max_length=4_200_000)

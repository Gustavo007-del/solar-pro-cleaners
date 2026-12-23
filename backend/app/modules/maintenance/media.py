"""Private Supabase Storage. Only return short-lived links after checking ownership."""
from base64 import b64decode
from io import BytesIO

import httpx
from PIL import Image, ImageOps
from sqlalchemy import func, select

from app.core.exceptions import AppError
from app.core.storage import prepare_private_image
from app.modules.bookings.models import Booking
from app.modules.maintenance.models import Attachment
from app.modules.maintenance.service import found, require


def enabled(settings):
    return bool(settings.private_media_origin and settings.private_media_key and settings.private_media_bucket)


def storage(settings, path, **kwargs):
    require(enabled(settings), "Private photo storage is unavailable.")
    key = settings.private_media_key.get_secret_value()
    headers = {"apikey": key, **kwargs.pop("headers", {})}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + key
    try:
        result = httpx.post(settings.private_media_origin + "/storage/v1/object/" + path,
                            headers=headers, timeout=8, **kwargs)
        result.raise_for_status()
        return result.json()
    except (httpx.HTTPError, ValueError):
        raise AppError(503, "storage_unavailable", "Photo storage is unavailable. Retry later.") from None


def upload(db, settings, b, data):
    require(b.status not in ("cancelled", "completed"))
    require(db.scalar(select(func.count()).select_from(Attachment).where(
        Attachment.booking_id == b.id, Attachment.kind == data.kind)) < 3, "Maximum three photos of each kind.")
    try:
        raw = b64decode(data.data, validate=True)
        prepare_private_image(settings, b.id, raw)
        with Image.open(BytesIO(raw), formats=["JPEG", "PNG"]) as image:
            if image.width * image.height > 20_000_000:
                raise ValueError
            image.thumbnail((1600, 1600))
            output = BytesIO()
            clean = ImageOps.exif_transpose(image).convert("RGB")
            clean.info.clear()
            clean.save(output, format="JPEG", quality=84)
        content = output.getvalue()
        photo = prepare_private_image(settings, b.id, content)
    except (OSError, ValueError, Image.DecompressionBombError):
        raise AppError(422, "invalid_photo", "Use a JPEG or PNG up to 3 MB and 20 megapixels.") from None
    storage(settings, settings.private_media_bucket + "/" + photo.key, content=content,
            headers={"Content-Type": photo.content_type})
    item = Attachment(booking_id=b.id, kind=data.kind, storage_key=photo.key)
    db.add(item)
    db.flush()
    return {"id": item.id}


def link(db, settings, pid, customer_id=None):
    stmt = select(Attachment).join(Booking).where(Attachment.id == pid)
    if customer_id:
        stmt = stmt.where(Booking.customer_id == customer_id)
    photo = found(db.scalar(stmt))
    require(enabled(settings), "Private photo storage is unavailable.")
    result = storage(settings, "sign/" + settings.private_media_bucket + "/" + photo.storage_key, json={"expiresIn": 120})
    path = result.get("signedURL", "")
    require(path.startswith("/object/sign/"), "Unable to open photo.")
    return {"url": settings.private_media_origin + "/storage/v1" + path}

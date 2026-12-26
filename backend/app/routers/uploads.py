import os
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Query, Request
from app.services.rate_limiter import enforce_rate_limit
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import (
    User,
    ExpenseAttachment,
    Expense,
    GroupExpense,
    GroupSettlement,
    GroupMember,
)
from app.dependencies.auth import get_current_user, get_current_user_from_header_or_query

router = APIRouter(prefix="/api/upload", tags=["Uploads & Attachments"])

UPLOAD_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "uploads", "receipts")
os.makedirs(UPLOAD_DIR, exist_ok=True)

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB


def _detect_magic_format(ext: str, content: bytes) -> bool:
    if not content:
        return False
    if ext in (".jpg", ".jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    if ext == ".pdf":
        return content.lstrip().startswith(b"%PDF-")
    return False


def link_attachment_record(
    db: Session,
    receipt_url: Optional[str],
    entity_type: str,
    entity_id: int,
    owner_user_id: Optional[int] = None,
):
    """Links an uploaded attachment metadata row to its owning Expense / GroupExpense / GroupSettlement."""
    if not receipt_url:
        return
    clean_name = os.path.basename(receipt_url.split("?")[0])
    att = db.query(ExpenseAttachment).filter(ExpenseAttachment.filename == clean_name).first()
    if att:
        if (
            owner_user_id is not None
            and att.uploaded_by != owner_user_id
            and not (att.entity_type == entity_type and att.entity_id == entity_id)
        ):
            raise HTTPException(status_code=403, detail="You are not authorized to attach this receipt")
        att.entity_type = entity_type
        att.entity_id = entity_id


def delete_attachment_if_unreferenced(db: Session, receipt_url: Optional[str]):
    """Deletes an orphaned receipt metadata row and file on disk once no expense/settlement references it."""
    if not receipt_url:
        return
    clean_name = os.path.basename(receipt_url.split("?")[0])
    if not clean_name:
        return
    canonical_url = f"/api/upload/receipts/{clean_name}"

    still_used = (
        db.query(Expense.id).filter(Expense.receipt_url == canonical_url).first() is not None
        or db.query(GroupExpense.id).filter(GroupExpense.receipt_url == canonical_url).first() is not None
        or db.query(GroupSettlement.id).filter(GroupSettlement.receipt_url == canonical_url).first() is not None
    )
    if still_used:
        return

    db.query(ExpenseAttachment).filter(ExpenseAttachment.filename == clean_name).delete(synchronize_session=False)
    file_path = os.path.join(UPLOAD_DIR, clean_name)
    if os.path.isfile(file_path):
        try:
            os.remove(file_path)
        except OSError:
            pass


@router.post("/receipt")
async def upload_receipt(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Securely uploads an expense or settlement receipt/proof (image or PDF) and saves metadata in MySQL.
    Validates extension, file signature bytes, and non-empty 10 MB size limit.
    """
    enforce_rate_limit(request, "upload_receipt", max_requests=25, window_seconds=60)
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file selected")

    _, ext = os.path.splitext(file.filename.lower())
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext}'. Allowed formats: JPG, JPEG, PNG, WEBP, PDF."
        )

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=400,
            detail="File size exceeds the 10 MB limit."
        )
    if not _detect_magic_format(ext, content):
        raise HTTPException(
            status_code=400,
            detail="File content does not match its declared image or PDF format."
        )

    unique_id = uuid.uuid4().hex[:12]
    safe_filename = f"receipt_{current_user.id}_{unique_id}{ext}"
    dest_path = os.path.join(UPLOAD_DIR, safe_filename)

    with open(dest_path, "wb") as f:
        f.write(content)

    canonical_ct = (
        "application/pdf"
        if ext == ".pdf"
        else "image/jpeg"
        if ext in (".jpg", ".jpeg")
        else f"image/{ext.lstrip('.')}"
    )

    receipt_url = f"/api/upload/receipts/{safe_filename}"
    att = ExpenseAttachment(
        uploaded_by=current_user.id,
        filename=safe_filename,
        original_filename=os.path.basename(file.filename)[:255],
        content_type=canonical_ct,
        file_size=len(content),
        receipt_url=receipt_url,
    )
    db.add(att)
    db.commit()

    return {
        "success": True,
        "id": att.id,
        "filename": safe_filename,
        "original_filename": att.original_filename,
        "receipt_url": receipt_url,
        "size": len(content),
        "content_type": att.content_type,
    }


def _can_user_access_attachment(db: Session, user: User, clean_filename: str) -> tuple[bool, Optional[ExpenseAttachment]]:
    att = db.query(ExpenseAttachment).filter(ExpenseAttachment.filename == clean_filename).first()
    if att:
        if att.uploaded_by == user.id:
            return True, att
        if att.entity_type == "expense" and att.entity_id:
            exp = db.query(Expense).filter(Expense.id == att.entity_id, Expense.user_id == user.id).first()
            return (exp is not None), att
        if att.entity_type == "group_expense" and att.entity_id:
            ge = db.query(GroupExpense).filter(GroupExpense.id == att.entity_id).first()
            if ge:
                mem = db.query(GroupMember).filter(
                    GroupMember.group_id == ge.group_id,
                    GroupMember.user_id == user.id,
                    GroupMember.status == "active",
                ).first()
                return (mem is not None), att
        if att.entity_type == "settlement" and att.entity_id:
            st = db.query(GroupSettlement).filter(GroupSettlement.id == att.entity_id).first()
            if st:
                mem = db.query(GroupMember).filter(
                    GroupMember.group_id == st.group_id,
                    GroupMember.user_id == user.id,
                    GroupMember.status == "active",
                ).first()
                return (mem is not None), att
        return False, att

    # Backward compatibility for legacy filenames created before ExpenseAttachment table
    url_suffix = f"/api/upload/receipts/{clean_filename}"
    exp_owner = db.query(Expense).filter(Expense.receipt_url == url_suffix, Expense.user_id == user.id).first()
    if exp_owner:
        return True, None
    ge_match = db.query(GroupExpense).filter(GroupExpense.receipt_url == url_suffix).first()
    if ge_match:
        mem = db.query(GroupMember).filter(
            GroupMember.group_id == ge_match.group_id,
            GroupMember.user_id == user.id,
            GroupMember.status == "active",
        ).first()
        return (mem is not None), None
    return clean_filename.startswith(f"receipt_{user.id}_"), None


@router.get("/receipts/{filename}")
def get_receipt(
    filename: str,
    download: Optional[int] = Query(0),
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    """Serves or downloads an authorized receipt attachment securely."""
    clean_filename = os.path.basename(filename)
    allowed, att = _can_user_access_attachment(db, current_user, clean_filename)
    if not allowed:
        raise HTTPException(status_code=403, detail="You are not authorized to view this receipt attachment")

    file_path = os.path.realpath(os.path.join(UPLOAD_DIR, clean_filename))
    upload_root = os.path.realpath(UPLOAD_DIR)
    if not (file_path == upload_root or file_path.startswith(upload_root + os.sep)):
        raise HTTPException(status_code=403, detail="Invalid receipt path")
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Receipt file not found")

    _, ext = os.path.splitext(clean_filename.lower())
    media_type = "application/octet-stream"
    if ext in [".jpg", ".jpeg"]:
        media_type = "image/jpeg"
    elif ext == ".png":
        media_type = "image/png"
    elif ext == ".webp":
        media_type = "image/webp"
    elif ext == ".pdf":
        media_type = "application/pdf"

    display_name = (
        os.path.basename(att.original_filename).replace('"', "")
        if att and att.original_filename
        else clean_filename
    )
    disposition = "attachment" if download else "inline"
    headers = {
        "Content-Disposition": f'{disposition}; filename="{display_name}"',
        "Cache-Control": "no-store, private, max-age=0",
        "X-Content-Type-Options": "nosniff",
    }
    return FileResponse(file_path, media_type=media_type, headers=headers)


@router.delete("/receipts/{filename}")
def delete_receipt_attachment(
    filename: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Removes an unlinked or owned receipt attachment from MySQL and disk storage."""
    clean_filename = os.path.basename(filename)
    allowed, att = _can_user_access_attachment(db, current_user, clean_filename)
    if not allowed or (att and att.uploaded_by != current_user.id) or (att is None and not clean_filename.startswith(f"receipt_{current_user.id}_")):
        raise HTTPException(status_code=403, detail="You are not authorized to remove this receipt")

    canonical_url = f"/api/upload/receipts/{clean_filename}"
    db.query(Expense).filter(Expense.receipt_url == canonical_url, Expense.user_id == current_user.id).update(
        {"receipt_url": None}, synchronize_session=False
    )
    db.flush()
    delete_attachment_if_unreferenced(db, canonical_url)
    db.commit()
    return {"message": "Receipt attachment removed"}

import os
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Query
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


def link_attachment_record(
    db: Session,
    receipt_url: Optional[str],
    entity_type: str,
    entity_id: int,
):
    """Links an uploaded attachment metadata row to its owning Expense / GroupExpense / GroupSettlement."""
    if not receipt_url:
        return
    clean_name = os.path.basename(receipt_url.split("?")[0])
    att = db.query(ExpenseAttachment).filter(ExpenseAttachment.filename == clean_name).first()
    if att:
        att.entity_type = entity_type
        att.entity_id = entity_id


@router.post("/receipt")
async def upload_receipt(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Securely uploads an expense or settlement receipt/proof (image or PDF) and saves metadata in MySQL.
    """
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file selected")

    _, ext = os.path.splitext(file.filename.lower())
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext}'. Allowed formats: JPG, JPEG, PNG, WEBP, PDF."
        )

    content = await file.read()
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=400,
            detail="File size exceeds the 10 MB limit."
        )

    unique_id = uuid.uuid4().hex[:12]
    safe_filename = f"receipt_{current_user.id}_{unique_id}{ext}"
    dest_path = os.path.join(UPLOAD_DIR, safe_filename)

    with open(dest_path, "wb") as f:
        f.write(content)

    receipt_url = f"/api/upload/receipts/{safe_filename}"
    att = ExpenseAttachment(
        uploaded_by=current_user.id,
        filename=safe_filename,
        original_filename=os.path.basename(file.filename)[:255],
        content_type=file.content_type or "application/octet-stream",
        file_size=len(content),
        receipt_url=receipt_url,
    )
    db.add(att)
    db.commit()

    return {
        "success": True,
        "id": att.id,
        "filename": safe_filename,
        "receipt_url": receipt_url,
        "size": len(content),
        "content_type": att.content_type,
    }


def _can_user_access_attachment(db: Session, user: User, clean_filename: str) -> bool:
    att = db.query(ExpenseAttachment).filter(ExpenseAttachment.filename == clean_filename).first()
    if att:
        if att.uploaded_by == user.id:
            return True
        if att.entity_type == "expense" and att.entity_id:
            exp = db.query(Expense).filter(Expense.id == att.entity_id, Expense.user_id == user.id).first()
            return exp is not None
        if att.entity_type == "group_expense" and att.entity_id:
            ge = db.query(GroupExpense).filter(GroupExpense.id == att.entity_id).first()
            if ge:
                mem = db.query(GroupMember).filter(
                    GroupMember.group_id == ge.group_id,
                    GroupMember.user_id == user.id,
                    GroupMember.status == "active",
                ).first()
                return mem is not None
        if att.entity_type == "settlement" and att.entity_id:
            st = db.query(GroupSettlement).filter(GroupSettlement.id == att.entity_id).first()
            if st:
                mem = db.query(GroupMember).filter(
                    GroupMember.group_id == st.group_id,
                    GroupMember.user_id == user.id,
                    GroupMember.status == "active",
                ).first()
                return mem is not None
        return False

    # Backward compatibility for legacy filenames created before ExpenseAttachment table
    url_suffix = f"/api/upload/receipts/{clean_filename}"
    exp_owner = db.query(Expense).filter(Expense.receipt_url == url_suffix, Expense.user_id == user.id).first()
    if exp_owner:
        return True
    ge_match = db.query(GroupExpense).filter(GroupExpense.receipt_url == url_suffix).first()
    if ge_match:
        mem = db.query(GroupMember).filter(
            GroupMember.group_id == ge_match.group_id,
            GroupMember.user_id == user.id,
            GroupMember.status == "active",
        ).first()
        return mem is not None
    # Allow uploader prefix match if unlinked yet (`receipt_{user_id}_...`)
    return clean_filename.startswith(f"receipt_{user.id}_")


@router.get("/receipts/{filename}")
def get_receipt(
    filename: str,
    download: Optional[int] = Query(0),
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    """Serves or downloads an authorized receipt attachment securely."""
    clean_filename = os.path.basename(filename)
    if not _can_user_access_attachment(db, current_user, clean_filename):
        raise HTTPException(status_code=403, detail="You are not authorized to view this receipt attachment")

    file_path = os.path.join(UPLOAD_DIR, clean_filename)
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

    headers = {}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{clean_filename}"'
    return FileResponse(file_path, media_type=media_type, headers=headers)

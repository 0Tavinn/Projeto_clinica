"""Private file storage for clinical record attachments."""
import os
import zipfile
from pathlib import Path
from typing import BinaryIO
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.exceptions import NotFoundError, ValidationAppError
from app.records.models import ClinicalAttachment
from app.records.service import RecordService
from app.users.models import User

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
ATTACHMENT_STORAGE_PATH = Path(
    os.getenv("CLINICAL_ATTACHMENT_DIR", "storage/clinical-attachments")
)

_ALLOWED_TYPES = {
    ".pdf": ("application/pdf", "pdf"),
    ".jpg": ("image/jpeg", "jpeg"),
    ".jpeg": ("image/jpeg", "jpeg"),
    ".docx": (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "docx",
    ),
    ".dcm": ("application/dicom", "dicom"),
}


def _safe_original_filename(filename: str | None) -> tuple[str, str]:
    if not filename:
        raise ValidationAppError("Selecione um arquivo para anexar.")

    name = filename.replace("\\", "/").rsplit("/", maxsplit=1)[-1]
    name = "".join(character for character in name if character.isprintable()).strip()
    if not name or len(name) > 255:
        raise ValidationAppError("O nome do arquivo é inválido ou muito longo.")

    extension = Path(name).suffix.lower()
    if extension not in _ALLOWED_TYPES:
        raise ValidationAppError(
            "Formato não permitido. Envie PDF, JPG/JPEG, DOCX ou DICOM."
        )
    return name, extension


def _validate_file_content(path: Path, extension: str) -> None:
    with path.open("rb") as file:
        header = file.read(132)

    expected_type = _ALLOWED_TYPES[extension][1]
    if expected_type == "pdf" and not header.startswith(b"%PDF-"):
        raise ValidationAppError("O conteúdo não corresponde a um arquivo PDF.")
    if expected_type == "jpeg" and not header.startswith(b"\xff\xd8\xff"):
        raise ValidationAppError("O conteúdo não corresponde a uma imagem JPEG.")
    if expected_type == "dicom" and header[128:132] != b"DICM":
        raise ValidationAppError("O conteúdo não corresponde a um arquivo DICOM.")
    if expected_type == "docx":
        try:
            with zipfile.ZipFile(path) as archive:
                names = archive.namelist()
        except zipfile.BadZipFile as error:
            raise ValidationAppError("O conteúdo não corresponde a um DOCX válido.") from error
        if len(names) > 2000:
            raise ValidationAppError("O DOCX contém estrutura inválida.")
        entries = set(names)
        if not {"[Content_Types].xml", "word/document.xml"}.issubset(entries):
            raise ValidationAppError("O conteúdo não corresponde a um DOCX válido.")


def list_patient_attachments(
    db: Session,
    current_user: User,
    patient_id: int,
) -> list[ClinicalAttachment]:
    record = RecordService(db, current_user).get_or_create_medical_record(patient_id)
    statement = (
        select(ClinicalAttachment)
        .where(ClinicalAttachment.medical_record_id == record.id)
        .order_by(ClinicalAttachment.created_at.desc(), ClinicalAttachment.id)
    )
    return list(db.execute(statement).scalars().all())


def save_patient_attachment(
    db: Session,
    current_user: User,
    patient_id: int,
    *,
    filename: str | None,
    content: BinaryIO,
) -> ClinicalAttachment:
    record = RecordService(db, current_user).get_or_create_medical_record(patient_id)
    original_filename, extension = _safe_original_filename(filename)
    dentist = current_user.dentist
    if dentist is None:
        raise ValidationAppError("Cadastro profissional de dentista não encontrado.")

    ATTACHMENT_STORAGE_PATH.mkdir(parents=True, exist_ok=True)
    attachment_id = uuid4().hex
    stored_path = ATTACHMENT_STORAGE_PATH / attachment_id
    size_bytes = 0

    try:
        with stored_path.open("xb") as destination:
            while True:
                chunk = content.read(64 * 1024)
                if not chunk:
                    break
                size_bytes += len(chunk)
                if size_bytes > MAX_ATTACHMENT_BYTES:
                    raise ValidationAppError(
                        "O arquivo excede o limite de 10 MB."
                    )
                destination.write(chunk)

        if size_bytes == 0:
            raise ValidationAppError("Não é possível anexar um arquivo vazio.")
        _validate_file_content(stored_path, extension)

        attachment = ClinicalAttachment(
            id=attachment_id,
            medical_record_id=record.id,
            uploaded_by_dentist_id=dentist.id,
            original_filename=original_filename,
            content_type=_ALLOWED_TYPES[extension][0],
            size_bytes=size_bytes,
        )
        db.add(attachment)
        db.commit()
        db.refresh(attachment)
        return attachment
    except Exception:
        db.rollback()
        stored_path.unlink(missing_ok=True)
        raise


def get_patient_attachment(
    db: Session,
    current_user: User,
    patient_id: int,
    attachment_id: str,
) -> tuple[ClinicalAttachment, Path]:
    record = RecordService(db, current_user).get_or_create_medical_record(patient_id)
    statement = select(ClinicalAttachment).where(
        ClinicalAttachment.id == attachment_id,
        ClinicalAttachment.medical_record_id == record.id,
    )
    attachment = db.execute(statement).scalar_one_or_none()
    if attachment is None:
        raise NotFoundError("Anexo não encontrado para este paciente.")

    stored_path = ATTACHMENT_STORAGE_PATH / attachment.id
    if not stored_path.is_file():
        raise NotFoundError("O arquivo anexado não está disponível no armazenamento.")
    return attachment, stored_path

from typing import Annotated

from fastapi import APIRouter, Depends, File, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.patients.schemas import PatientRead
from app.security.auth import CurrentClinicalRecordsUser
from app.records import attachments
from app.records.schemas import (
    ClinicalAttachmentResponse,
    ClinicalEvolutionDraftCreate,
    ClinicalEvolutionResponse,
    ClinicalEvolutionUpdate,
    MedicalRecordResponse,
)
from app.records.service import RecordService

router = APIRouter(prefix="/patients", tags=["Medical Records & Evolutions"])


@router.get("/records/accessible", response_model=list[PatientRead])
def list_accessible_patients(
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> list[PatientRead]:
    service = RecordService(db, current_user)
    return service.list_accessible_patients()


@router.get(
    "/{patient_id}/attachments",
    response_model=list[ClinicalAttachmentResponse],
)
def list_attachments(
    patient_id: int,
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> list[ClinicalAttachmentResponse]:
    return attachments.list_patient_attachments(db, current_user, patient_id)


@router.post(
    "/{patient_id}/attachments",
    response_model=ClinicalAttachmentResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_attachment(
    patient_id: int,
    file: Annotated[UploadFile, File()],
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> ClinicalAttachmentResponse:
    return attachments.save_patient_attachment(
        db,
        current_user,
        patient_id,
        filename=file.filename,
        content=file.file,
    )


@router.get("/{patient_id}/attachments/{attachment_id}")
def download_attachment(
    patient_id: int,
    attachment_id: str,
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> FileResponse:
    attachment, stored_path = attachments.get_patient_attachment(
        db,
        current_user,
        patient_id,
        attachment_id,
    )
    return FileResponse(
        stored_path,
        media_type=attachment.content_type,
        filename=attachment.original_filename,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.get("/{patient_id}/record", response_model=MedicalRecordResponse)
def get_or_open_medical_record(
    patient_id: int,
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> MedicalRecordResponse:
    service = RecordService(db, current_user)
    return service.get_or_create_medical_record(patient_id)


@router.get("/{patient_id}/evolutions", response_model=list[ClinicalEvolutionResponse])
def list_clinical_evolutions(
    patient_id: int,
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> list[ClinicalEvolutionResponse]:
    service = RecordService(db, current_user)
    return service.list_evolutions(patient_id)


@router.post(
    "/evolutions",
    response_model=ClinicalEvolutionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_evolution_draft(
    data: ClinicalEvolutionDraftCreate,
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> ClinicalEvolutionResponse:
    service = RecordService(db, current_user)
    return service.create_evolution_draft(data)


@router.patch("/evolutions/{evolution_id}/draft", response_model=ClinicalEvolutionResponse)
def update_evolution_draft(
    evolution_id: int,
    data: ClinicalEvolutionUpdate,
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> ClinicalEvolutionResponse:
    service = RecordService(db, current_user)
    return service.update_draft(evolution_id, data)


@router.post("/evolutions/{evolution_id}/finalize", response_model=ClinicalEvolutionResponse)
def finalize_evolution(
    evolution_id: int,
    current_user: CurrentClinicalRecordsUser,
    db: Annotated[Session, Depends(get_db)],
) -> ClinicalEvolutionResponse:
    service = RecordService(db, current_user)
    return service.finalize_evolution(evolution_id)
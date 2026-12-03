from typing import Optional
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class DentistInfoResponse(BaseModel):
    """Sub-schema para exibir os dados do autor da evolução."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    cro_number: str
    cro_state: str


class MedicalRecordBase(BaseModel):
    general_notes: Optional[str] = None


class MedicalRecordCreate(MedicalRecordBase):
    patient_id: int


class MedicalRecordResponse(MedicalRecordBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    patient_id: int
    opened_at: datetime
    updated_at: datetime


class ClinicalEvolutionBase(BaseModel):
    description: str
    procedure_performed: Optional[str] = None
    notes: Optional[str] = None
    appointment_id: Optional[int] = None
    duration_minutes: Optional[int] = Field(default=None, gt=0)


class ClinicalEvolutionDraftCreate(ClinicalEvolutionBase):
    patient_id: int


class ClinicalEvolutionUpdate(BaseModel):
    description: Optional[str] = None
    procedure_performed: Optional[str] = None
    notes: Optional[str] = None
    duration_minutes: Optional[int] = Field(default=None, gt=0)


class ClinicalEvolutionResponse(ClinicalEvolutionBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    medical_record_id: int
    status: str
    recorded_at: datetime
    finalized_at: Optional[datetime]
    created_at: datetime
    dentist: DentistInfoResponse


class ClinicalAttachmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    original_filename: str
    content_type: str
    size_bytes: int
    created_at: datetime

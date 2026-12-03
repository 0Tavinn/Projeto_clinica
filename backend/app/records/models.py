"""Models ORM dos prontuários e evoluções clínicas."""
from __future__ import annotations

import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.dentists.models import Dentist
    from app.patients.models import Patient


class MedicalRecord(Base):
    """Mapeia a tabela `medical_records` do PostgreSQL."""

    __tablename__ = "medical_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    patient_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("patients.id", ondelete="RESTRICT"),
        unique=True,
        nullable=False
    )
    opened_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    general_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    # Relacionamentos
    patient: Mapped[Patient] = relationship(
        "Patient",
        back_populates="medical_record",
    )
    evolutions: Mapped[list["ClinicalEvolution"]] = relationship(
        "ClinicalEvolution", back_populates="medical_record", cascade="all, delete-orphan"
    )

    def __repr__(self) -> str:
        return f"<MedicalRecord id={self.id} patient_id={self.patient_id}>"


class ClinicalEvolution(Base):
    """Mapeia a tabela `clinical_evolutions` do PostgreSQL."""

    __tablename__ = "clinical_evolutions"
    __table_args__ = (
        CheckConstraint(
            "duration_minutes IS NULL OR duration_minutes > 0",
            name="ck_clinical_evolutions_duration",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    medical_record_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("medical_records.id", ondelete="RESTRICT"),
        nullable=False
    )
    dentist_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("dentists.id", ondelete="RESTRICT"),
        nullable=False
    )
    appointment_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("appointments.id", ondelete="RESTRICT"),
        unique=True,
        nullable=True
    )
    recorded_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="DRAFT"
    )  # DRAFT ou FINALIZED
    description: Mapped[str] = mapped_column(Text, nullable=False)
    procedure_performed: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    finalized_at: Mapped[datetime.datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    # Relacionamentos
    medical_record: Mapped[MedicalRecord] = relationship(
        "MedicalRecord",
        back_populates="evolutions",
    )
    dentist: Mapped[Dentist] = relationship("Dentist")

    def __repr__(self) -> str:
        return f"<ClinicalEvolution id={self.id} status={self.status} dentist_id={self.dentist_id}>"


class ClinicalAttachment(Base):
    """Metadados de um arquivo privado anexado ao prontuário."""

    __tablename__ = "clinical_attachments"
    __table_args__ = (
        CheckConstraint(
            "size_bytes > 0 AND size_bytes <= 10485760",
            name="ck_clinical_attachments_size",
        ),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    medical_record_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("medical_records.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    uploaded_by_dentist_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("dentists.id", ondelete="RESTRICT"),
        nullable=False,
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(127), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
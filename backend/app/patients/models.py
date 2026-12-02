"""Model ORM da tabela patients."""
import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.records.models import MedicalRecord


class Patient(Base):
    """Mapeia a tabela patients do PostgreSQL."""

    __tablename__ = "patients"
    __table_args__ = (
        UniqueConstraint("clinic_id", "cpf", name="uq_patients_clinic_cpf"),
        UniqueConstraint(
            "clinic_id",
            "medical_record_number",
            name="uq_patients_clinic_record",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    clinic_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("clinics.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    cpf: Mapped[str] = mapped_column(String(11), nullable=False)
    medical_record_number: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )
    birth_date: Mapped[datetime.date] = mapped_column(Date, nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default="true",
    )
    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    medical_record: Mapped["MedicalRecord | None"] = relationship(
        "MedicalRecord",
        back_populates="patient",
        uselist=False,
    )
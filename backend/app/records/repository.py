from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from app.appointments.models import Appointment
from app.patients.models import Patient
from app.records.models import MedicalRecord, ClinicalEvolution


class RecordRepository:
    def __init__(self, db: Session):
        self.db = db

    # -- Prontuários --
    def get_medical_record_by_patient(self, patient_id: int) -> MedicalRecord | None:
        statement = select(MedicalRecord).where(
            MedicalRecord.patient_id == patient_id
        )
        return self.db.execute(statement).scalar_one_or_none()

    def dentist_has_patient_relationship(
        self,
        patient_id: int,
        dentist_id: int,
        clinic_id: int,
    ) -> bool:
        appointment_exists = (
            select(Appointment.id)
            .where(
                Appointment.patient_id == patient_id,
                Appointment.dentist_id == dentist_id,
                Appointment.clinic_id == clinic_id,
            )
            .exists()
        )
        authored_evolution_exists = (
            select(ClinicalEvolution.id)
            .join(MedicalRecord)
            .where(
                MedicalRecord.patient_id == patient_id,
                ClinicalEvolution.dentist_id == dentist_id,
            )
            .exists()
        )
        statement = select(
            or_(appointment_exists, authored_evolution_exists)
        )
        return bool(self.db.execute(statement).scalar_one())

    def list_patients_for_dentist(
        self,
        dentist_id: int,
        clinic_id: int,
    ) -> list[Patient]:
        appointment_exists = (
            select(Appointment.id)
            .where(
                Appointment.patient_id == Patient.id,
                Appointment.dentist_id == dentist_id,
                Appointment.clinic_id == clinic_id,
            )
            .exists()
        )
        authored_evolution_exists = (
            select(ClinicalEvolution.id)
            .join(MedicalRecord)
            .where(
                MedicalRecord.patient_id == Patient.id,
                ClinicalEvolution.dentist_id == dentist_id,
            )
            .exists()
        )
        statement = (
            select(Patient)
            .where(
                Patient.clinic_id == clinic_id,
                or_(appointment_exists, authored_evolution_exists),
            )
            .order_by(Patient.full_name)
        )
        return list(self.db.execute(statement).scalars().all())

    def create_medical_record(
        self,
        patient_id: int,
        general_notes: str | None = None,
    ) -> MedicalRecord:
        record = MedicalRecord(patient_id=patient_id, general_notes=general_notes)
        self.db.add(record)
        self.db.commit()
        self.db.refresh(record)
        return record

    # -- Evoluções --
    def get_evolutions_by_record(self, medical_record_id: int) -> list[ClinicalEvolution]:
        statement = (
            select(ClinicalEvolution)
            .options(joinedload(ClinicalEvolution.dentist))
            .where(ClinicalEvolution.medical_record_id == medical_record_id)
            .order_by(ClinicalEvolution.recorded_at.desc())
        )
        return list(self.db.execute(statement).scalars().all())

    def get_evolution_by_id(self, evolution_id: int) -> ClinicalEvolution | None:
        return self.db.get(ClinicalEvolution, evolution_id)

    def create_evolution(self, evolution: ClinicalEvolution) -> ClinicalEvolution:
        self.db.add(evolution)
        self.db.commit()
        self.db.refresh(evolution)
        return evolution

    def update_evolution(self, evolution: ClinicalEvolution) -> ClinicalEvolution:
        self.db.commit()
        self.db.refresh(evolution)
        return evolution

    def delete_evolution(self, evolution: ClinicalEvolution) -> None:
        self.db.delete(evolution)
        self.db.commit()
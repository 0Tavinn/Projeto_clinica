"""Regras de negócio para prontuários e evoluções clínicas."""
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.appointments.models import Appointment
from app.common.exceptions import (
    ForbiddenError,
    InvalidTransitionError,
    NotFoundError,
)
from app.dentists.models import Dentist
from app.patients.models import Patient
from app.records.models import ClinicalEvolution, MedicalRecord
from app.records.repository import RecordRepository
from app.records.schemas import ClinicalEvolutionDraftCreate, ClinicalEvolutionUpdate
from app.security.roles import Role
from app.users.models import User


class RecordService:
    def __init__(self, db: Session, current_user: User):
        self.db = db
        self.repo = RecordRepository(db)
        self.current_user = current_user

        if current_user.role is not Role.DENTIST:
            raise ForbiddenError(
                "Apenas profissionais de saúde podem acessar conteúdos clínicos."
            )

    def _verify_patient_access(self, patient_id: int) -> Patient:
        patient = self.db.get(Patient, patient_id)
        if patient is None:
            raise NotFoundError("Paciente não encontrado no sistema.")

        if patient.clinic_id != self.current_user.clinic_id:
            raise ForbiddenError(
                "Acesso negado: Este paciente pertence a outra clínica."
            )
        return patient

    def _verify_patient_record_access(self, patient_id: int) -> Patient:
        patient = self._verify_patient_access(patient_id)
        dentist = self._current_dentist()
        if not self.repo.dentist_has_patient_relationship(
            patient_id,
            dentist.id,
            self.current_user.clinic_id,
        ):
            raise ForbiddenError(
                "Acesso negado: Você não possui vínculo clínico com este paciente."
            )
        return patient

    def _current_dentist(self) -> Dentist:
        dentist = self.current_user.dentist
        if dentist is None:
            raise ForbiddenError(
                "O usuário não possui cadastro profissional de dentista."
            )
        return dentist

    def list_accessible_patients(self) -> list[Patient]:
        dentist = self._current_dentist()
        return self.repo.list_patients_for_dentist(
            dentist.id,
            self.current_user.clinic_id,
        )

    def _get_or_create_medical_record(
        self,
        patient_id: int,
        general_notes: str | None = None,
    ) -> MedicalRecord:
        record = self.repo.get_medical_record_by_patient(patient_id)
        if record is None:
            record = self.repo.create_medical_record(patient_id, general_notes)
        return record

    def get_or_create_medical_record(
        self,
        patient_id: int,
        general_notes: str | None = None,
    ) -> MedicalRecord:
        self._verify_patient_record_access(patient_id)
        return self._get_or_create_medical_record(patient_id, general_notes)

    def list_evolutions(self, patient_id: int) -> list[ClinicalEvolution]:
        self._verify_patient_record_access(patient_id)
        record = self.repo.get_medical_record_by_patient(patient_id)
        if record is None:
            raise NotFoundError("Prontuário ainda não foi aberto para este paciente.")
        return self.repo.get_evolutions_by_record(record.id)

    def _verify_appointment(
        self,
        appointment_id: int,
        *,
        patient_id: int,
        dentist_id: int,
    ) -> None:
        appointment = self.db.get(Appointment, appointment_id)
        if (
            appointment is None
            or appointment.clinic_id != self.current_user.clinic_id
            or appointment.patient_id != patient_id
        ):
            raise NotFoundError("Consulta não encontrada para este paciente.")
        if appointment.dentist_id != dentist_id:
            raise ForbiddenError("A consulta pertence a outro dentista.")

    def create_evolution_draft(
        self,
        data: ClinicalEvolutionDraftCreate,
    ) -> ClinicalEvolution:
        self._verify_patient_record_access(data.patient_id)
        dentist = self._current_dentist()
        if data.appointment_id is not None:
            self._verify_appointment(
                data.appointment_id,
                patient_id=data.patient_id,
                dentist_id=dentist.id,
            )

        record = self._get_or_create_medical_record(data.patient_id)
        evolution = ClinicalEvolution(
            medical_record_id=record.id,
            dentist_id=dentist.id,
            appointment_id=data.appointment_id,
            description=data.description,
            procedure_performed=data.procedure_performed,
            notes=data.notes,
            duration_minutes=data.duration_minutes,
            status="DRAFT",
        )
        return self.repo.create_evolution(evolution)

    def _verify_evolution_access(self, evolution_id: int) -> ClinicalEvolution:
        evolution = self.repo.get_evolution_by_id(evolution_id)
        if evolution is None:
            raise NotFoundError("Evolução clínica não encontrada.")

        if evolution.medical_record.patient.clinic_id != self.current_user.clinic_id:
            raise ForbiddenError("Acesso negado: Registro pertence a outra clínica.")
        return evolution

    def update_draft(
        self,
        evolution_id: int,
        data: ClinicalEvolutionUpdate,
    ) -> ClinicalEvolution:
        evolution = self._verify_evolution_access(evolution_id)
        if evolution.status == "FINALIZED":
            raise InvalidTransitionError(
                "Registro inalterável: Evoluções finalizadas não podem ser editadas."
            )

        if evolution.dentist_id != self._current_dentist().id:
            raise ForbiddenError("Você só pode editar seus próprios rascunhos.")

        changes = data.model_dump(exclude_unset=True)
        for field_name, value in changes.items():
            if value is not None or field_name == "duration_minutes":
                setattr(evolution, field_name, value)
        return self.repo.update_evolution(evolution)

    def finalize_evolution(self, evolution_id: int) -> ClinicalEvolution:
        evolution = self._verify_evolution_access(evolution_id)
        if evolution.dentist_id != self._current_dentist().id:
            raise ForbiddenError("Você só pode finalizar suas próprias evoluções.")
        if evolution.status == "FINALIZED":
            raise InvalidTransitionError("Esta evolução já está finalizada.")

        evolution.status = "FINALIZED"
        evolution.finalized_at = datetime.now(timezone.utc)
        return self.repo.update_evolution(evolution)

    def delete_evolution(self, evolution_id: int) -> None:
        evolution = self._verify_evolution_access(evolution_id)
        if evolution.status == "FINALIZED":
            raise InvalidTransitionError(
                "Violação de Prontuário: É legalmente proibido excluir "
                "uma evolução clínica finalizada."
            )
        if evolution.dentist_id != self._current_dentist().id:
            raise ForbiddenError("Você só pode excluir seus próprios rascunhos.")
        self.repo.delete_evolution(evolution)

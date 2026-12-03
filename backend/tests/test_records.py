import datetime
from io import BytesIO
import zipfile

import pytest

from app.appointments.models import Appointment, AppointmentStatus
from app.common.exceptions import ForbiddenError
from app.dentists.models import Dentist
from app.patients.models import Patient
from app.records.models import MedicalRecord
from app.records import attachments as attachment_storage
from app.records.schemas import ClinicalEvolutionDraftCreate
from app.records.service import RecordService
from app.security.roles import Role
from app.users.models import User
from tests.conftest import _make_user, auth_headers


CLINICAL_PASSWORD = "SenhaClinica@123"


def clinical_auth_headers(client, email: str, account_password: str = "Senha@1234"):
    account_headers = auth_headers(client, email, account_password)
    configured = client.put(
        "/api/v1/auth/clinical-access/password",
        headers=account_headers,
        json={
            "account_password": account_password,
            "clinical_password": CLINICAL_PASSWORD,
        },
    )
    assert configured.status_code == 204, configured.text

    unlocked = client.post(
        "/api/v1/auth/clinical-access/unlock",
        headers=account_headers,
        json={"clinical_password": CLINICAL_PASSWORD},
    )
    assert unlocked.status_code == 200, unlocked.text
    return {"Authorization": f"Bearer {unlocked.json()['access_token']}"}


def _patient(db_session, clinic, *, cpf: str) -> Patient:
    patient = Patient(
        clinic_id=clinic.id,
        full_name=f"Paciente {cpf[-4:]}",
        cpf=cpf,
        medical_record_number=f"PRONT-{cpf[-4:]}",
        birth_date=datetime.date(1990, 1, 1),
    )
    db_session.add(patient)
    db_session.commit()
    db_session.refresh(patient)
    return patient


def _dentist(db_session, dentist_user: User, *, cro: str) -> Dentist:
    dentist = Dentist(
        user_id=dentist_user.id,
        cro_number=cro,
        cro_state="PE",
    )
    db_session.add(dentist)
    db_session.commit()
    db_session.refresh(dentist)
    return dentist


def _appointment(
    db_session,
    clinic,
    patient: Patient,
    dentist: Dentist,
) -> Appointment:
    appointment = Appointment(
        clinic_id=clinic.id,
        patient_id=patient.id,
        dentist_id=dentist.id,
        scheduled_at=datetime.datetime.now(datetime.timezone.utc)
        + datetime.timedelta(days=1),
        duration_minutes=30,
        status=AppointmentStatus.SCHEDULED,
    )
    db_session.add(appointment)
    db_session.commit()
    db_session.refresh(appointment)
    return appointment


def _docx_bytes() -> bytes:
    content = BytesIO()
    with zipfile.ZipFile(content, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", "<document/>")
    return content.getvalue()


@pytest.mark.parametrize(
    ("filename", "content", "expected_type"),
    [
        ("radiograph.pdf", b"%PDF-1.7\nclinical test", "application/pdf"),
        ("photo.JPG", b"\xff\xd8\xffclinical test", "image/jpeg"),
        ("report.docx", _docx_bytes(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        ("scan.dcm", b"\x00" * 128 + b"DICM" + b"clinical test", "application/dicom"),
    ],
)
def test_clinical_attachments_upload_list_and_download(
    client,
    db_session,
    clinic,
    dentist_user,
    monkeypatch,
    tmp_path,
    filename,
    content,
    expected_type,
):
    dentist = _dentist(db_session, dentist_user, cro="12353")
    patient = _patient(db_session, clinic, cpf="12345678912")
    _appointment(db_session, clinic, patient, dentist)
    monkeypatch.setattr(attachment_storage, "ATTACHMENT_STORAGE_PATH", tmp_path)

    account_headers = auth_headers(client, dentist_user.email)
    denied = client.get(
        f"/api/v1/patients/{patient.id}/attachments",
        headers=account_headers,
    )
    assert denied.status_code == 401
    headers = clinical_auth_headers(client, dentist_user.email)

    uploaded = client.post(
        f"/api/v1/patients/{patient.id}/attachments",
        headers=headers,
        files={"file": (filename, content, "application/octet-stream")},
    )
    assert uploaded.status_code == 201, uploaded.text
    metadata = uploaded.json()
    assert metadata["original_filename"] == filename
    assert metadata["content_type"] == expected_type
    assert metadata["size_bytes"] == len(content)
    assert len(list(tmp_path.iterdir())) == 1
    assert filename not in next(tmp_path.iterdir()).name

    listed = client.get(
        f"/api/v1/patients/{patient.id}/attachments",
        headers=headers,
    )
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [metadata["id"]]

    downloaded = client.get(
        f"/api/v1/patients/{patient.id}/attachments/{metadata['id']}",
        headers=headers,
    )
    assert downloaded.status_code == 200
    assert downloaded.content == content
    assert "attachment" in downloaded.headers["content-disposition"]
    assert downloaded.headers["x-content-type-options"] == "nosniff"


def test_clinical_attachments_reject_invalid_type_and_oversized_file(
    client,
    db_session,
    clinic,
    dentist_user,
    monkeypatch,
    tmp_path,
):
    dentist = _dentist(db_session, dentist_user, cro="12354")
    patient = _patient(db_session, clinic, cpf="12345678913")
    _appointment(db_session, clinic, patient, dentist)
    monkeypatch.setattr(attachment_storage, "ATTACHMENT_STORAGE_PATH", tmp_path)
    headers = clinical_auth_headers(client, dentist_user.email)

    invalid_type = client.post(
        f"/api/v1/patients/{patient.id}/attachments",
        headers=headers,
        files={"file": ("program.exe", b"MZinvalid", "application/octet-stream")},
    )
    assert invalid_type.status_code == 422

    invalid_content = client.post(
        f"/api/v1/patients/{patient.id}/attachments",
        headers=headers,
        files={"file": ("not-a-pdf.pdf", b"not a pdf", "application/pdf")},
    )
    assert invalid_content.status_code == 422

    oversized = b"%PDF-1.7\n" + b"x" * (10 * 1024 * 1024)
    too_large = client.post(
        f"/api/v1/patients/{patient.id}/attachments",
        headers=headers,
        files={"file": ("large.pdf", oversized, "application/pdf")},
    )
    assert too_large.status_code == 422
    assert list(tmp_path.iterdir()) == []


def test_record_routes_are_registered_and_require_dentist(
    client,
    administrator_user,
    dentist_user,
    db_session,
    clinic,
):
    dentist = _dentist(db_session, dentist_user, cro="12350")
    patient = _patient(db_session, clinic, cpf="12345678901")
    _appointment(db_session, clinic, patient, dentist)
    administrator_headers = auth_headers(client, administrator_user.email)

    denied = client.get(
        f"/api/v1/patients/{patient.id}/record",
        headers=administrator_headers,
    )
    assert denied.status_code == 401
    assert client.get(
        "/api/v1/auth/clinical-access",
        headers=administrator_headers,
    ).status_code == 403

    dentist_headers = clinical_auth_headers(client, dentist_user.email)
    response = client.get(
        f"/api/v1/patients/{patient.id}/record",
        headers=dentist_headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["patient_id"] == patient.id

    paths = client.get("/openapi.json").json()["paths"]
    assert f"/api/v1/patients/{patient.id}/record" not in paths
    assert "/api/v1/patients/{patient_id}/record" in paths
    assert "/api/v1/patients/evolutions" in paths


def test_clinical_password_unlocks_only_clinical_routes(
    client,
    dentist_user,
    db_session,
):
    _dentist(db_session, dentist_user, cro="12351")
    account_headers = auth_headers(client, dentist_user.email)

    status = client.get(
        "/api/v1/auth/clinical-access",
        headers=account_headers,
    )
    assert status.status_code == 200
    assert status.json()["password_configured"] is False

    invalid_setup = client.put(
        "/api/v1/auth/clinical-access/password",
        headers=account_headers,
        json={
            "account_password": "wrong-password",
            "clinical_password": CLINICAL_PASSWORD,
        },
    )
    assert invalid_setup.status_code == 401

    configured = client.put(
        "/api/v1/auth/clinical-access/password",
        headers=account_headers,
        json={
            "account_password": "Senha@1234",
            "clinical_password": CLINICAL_PASSWORD,
        },
    )
    assert configured.status_code == 204

    invalid_unlock = client.post(
        "/api/v1/auth/clinical-access/unlock",
        headers=account_headers,
        json={"clinical_password": "SenhaClínicaErrada"},
    )
    assert invalid_unlock.status_code == 401

    unlocked = client.post(
        "/api/v1/auth/clinical-access/unlock",
        headers=account_headers,
        json={"clinical_password": CLINICAL_PASSWORD},
    )
    assert unlocked.status_code == 200
    clinical_headers = {
        "Authorization": f"Bearer {unlocked.json()['access_token']}"
    }
    assert client.get("/api/v1/auth/me", headers=clinical_headers).status_code == 401
    assert client.get(
        "/api/v1/auth/clinical-access",
        headers=clinical_headers,
    ).status_code == 401

    changed_password = "SenhaClinicaNova@456"
    reset = client.put(
        "/api/v1/auth/clinical-access/password",
        headers=account_headers,
        json={
            "account_password": "Senha@1234",
            "clinical_password": changed_password,
        },
    )
    assert reset.status_code == 204
    revoked = client.get(
        "/api/v1/patients/records/accessible",
        headers=clinical_headers,
    )
    assert revoked.status_code == 401


def test_clinical_access_lists_only_linked_patients(
    client,
    db_session,
    clinic,
    dentist_user,
):
    dentist = _dentist(db_session, dentist_user, cro="12352")
    linked_patient = _patient(db_session, clinic, cpf="12345678910")
    _patient(db_session, clinic, cpf="12345678911")
    _appointment(db_session, clinic, linked_patient, dentist)
    headers = clinical_auth_headers(client, dentist_user.email)

    response = client.get(
        "/api/v1/patients/records/accessible",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert [patient["id"] for patient in response.json()] == [linked_patient.id]


def test_evolution_creation_validates_appointment_ownership_and_finalization(
    client,
    db_session,
    clinic,
    dentist_user,
):
    dentist = _dentist(db_session, dentist_user, cro="12345")
    patient = _patient(db_session, clinic, cpf="12345678902")
    other_patient = _patient(db_session, clinic, cpf="12345678903")
    appointment = _appointment(db_session, clinic, patient, dentist)
    other_patient_appointment = _appointment(
        db_session,
        clinic,
        other_patient,
        dentist,
    )
    headers = clinical_auth_headers(client, dentist_user.email)

    wrong_patient = client.post(
        "/api/v1/patients/evolutions",
        headers=headers,
        json={
            "patient_id": patient.id,
            "appointment_id": other_patient_appointment.id,
            "description": "Evolução de teste",
        },
    )
    assert wrong_patient.status_code == 404

    created = client.post(
        "/api/v1/patients/evolutions",
        headers=headers,
        json={
            "patient_id": patient.id,
            "appointment_id": appointment.id,
            "description": "Evolução de teste",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["dentist"]["id"] == dentist.id

    evolution_id = created.json()["id"]
    finalized = client.post(
        f"/api/v1/patients/evolutions/{evolution_id}/finalize",
        headers=headers,
    )
    assert finalized.status_code == 200, finalized.text
    assert finalized.json()["status"] == "FINALIZED"

    update = client.patch(
        f"/api/v1/patients/evolutions/{evolution_id}/draft",
        headers=headers,
        json={"description": "Tentativa de alteração"},
    )
    assert update.status_code == 422


def test_evolution_requires_professional_profile(
    db_session,
    clinic,
    dentist_user,
):
    patient = _patient(db_session, clinic, cpf="12345678904")
    service = RecordService(db_session, dentist_user)

    with pytest.raises(ForbiddenError, match="cadastro profissional"):
        service.create_evolution_draft(
            ClinicalEvolutionDraftCreate(
                patient_id=patient.id,
                description="Evolução sem perfil profissional",
            )
        )


def test_evolution_cannot_be_linked_to_another_dentist_appointment(
    client,
    db_session,
    clinic,
    dentist_user,
):
    _dentist(db_session, dentist_user, cro="12346")
    other_user = _make_user(
        db_session,
        clinic,
        email="outro.dentista@clinica.example.com",
        cpf="00000000030",
        role=Role.DENTIST,
    )
    other_dentist = _dentist(db_session, other_user, cro="54321")
    patient = _patient(db_session, clinic, cpf="12345678905")
    appointment = _appointment(db_session, clinic, patient, other_dentist)
    headers = clinical_auth_headers(client, dentist_user.email)

    response = client.post(
        "/api/v1/patients/evolutions",
        headers=headers,
        json={
            "patient_id": patient.id,
            "appointment_id": appointment.id,
            "description": "Evolução não autorizada",
        },
    )
    assert response.status_code == 403


def test_evolution_update_only_changes_supplied_fields(
    client,
    db_session,
    clinic,
    dentist_user,
):
    dentist = _dentist(db_session, dentist_user, cro="12347")
    patient = _patient(db_session, clinic, cpf="12345678906")
    appointment = _appointment(db_session, clinic, patient, dentist)
    headers = clinical_auth_headers(client, dentist_user.email)
    created = client.post(
        "/api/v1/patients/evolutions",
        headers=headers,
        json={
            "patient_id": patient.id,
            "appointment_id": appointment.id,
            "description": "Descrição inicial",
            "notes": "Observação inicial",
            "duration_minutes": 42,
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["duration_minutes"] == 42

    response = client.patch(
        f"/api/v1/patients/evolutions/{created.json()['id']}/draft",
        headers=headers,
        json={"description": "Descrição atualizada", "duration_minutes": 55},
    )
    assert response.status_code == 200, response.text
    assert response.json()["description"] == "Descrição atualizada"
    assert response.json()["notes"] == "Observação inicial"
    assert response.json()["duration_minutes"] == 55

    cleared_duration = client.patch(
        f"/api/v1/patients/evolutions/{created.json()['id']}/draft",
        headers=headers,
        json={"duration_minutes": None},
    )
    assert cleared_duration.status_code == 200, cleared_duration.text
    assert cleared_duration.json()["duration_minutes"] is None


@pytest.mark.parametrize("duration_minutes", [0, -1])
def test_evolution_duration_must_be_positive(
    client,
    db_session,
    clinic,
    dentist_user,
    duration_minutes,
):
    dentist = _dentist(db_session, dentist_user, cro="12349")
    patient = _patient(db_session, clinic, cpf="12345678908")
    headers = clinical_auth_headers(client, dentist_user.email)

    response = client.post(
        "/api/v1/patients/evolutions",
        headers=headers,
        json={
            "patient_id": patient.id,
            "description": "Evolução com duração inválida",
            "duration_minutes": duration_minutes,
        },
    )

    assert response.status_code == 422


def test_record_access_requires_dentist_patient_relationship(
    client,
    db_session,
    clinic,
    dentist_user,
):
    dentist = _dentist(db_session, dentist_user, cro="12348")
    other_user = _make_user(
        db_session,
        clinic,
        email="outro.acesso@clinica.example.com",
        cpf="00000000031",
        role=Role.DENTIST,
    )
    _dentist(db_session, other_user, cro="54322")
    patient = _patient(db_session, clinic, cpf="12345678907")
    appointment = _appointment(db_session, clinic, patient, dentist)
    appointment.status = AppointmentStatus.CANCELED
    db_session.commit()

    unrelated_headers = clinical_auth_headers(client, other_user.email)
    assert client.get(
        f"/api/v1/patients/{patient.id}/record",
        headers=unrelated_headers,
    ).status_code == 403
    assert client.get(
        f"/api/v1/patients/{patient.id}/evolutions",
        headers=unrelated_headers,
    ).status_code == 403
    assert (
        db_session.query(MedicalRecord)
        .filter_by(patient_id=patient.id)
        .first()
        is None
    )
    assert client.post(
        "/api/v1/patients/evolutions",
        headers=unrelated_headers,
        json={"patient_id": patient.id, "description": "Sem vínculo"},
    ).status_code == 403

    dentist_headers = clinical_auth_headers(client, dentist_user.email)
    record = client.get(
        f"/api/v1/patients/{patient.id}/record",
        headers=dentist_headers,
    )
    assert record.status_code == 200, record.text
    evolutions = client.get(
        f"/api/v1/patients/{patient.id}/evolutions",
        headers=dentist_headers,
    )
    assert evolutions.status_code == 200, evolutions.text


def test_evolution_author_retains_record_access_after_appointment_removal(
    client,
    db_session,
    clinic,
    dentist_user,
):
    dentist = _dentist(db_session, dentist_user, cro="12349")
    other_user = _make_user(
        db_session,
        clinic,
        email="outro.historico@clinica.example.com",
        cpf="00000000032",
        role=Role.DENTIST,
    )
    _dentist(db_session, other_user, cro="54323")
    patient = _patient(db_session, clinic, cpf="12345678908")
    appointment = _appointment(db_session, clinic, patient, dentist)
    dentist_headers = clinical_auth_headers(client, dentist_user.email)

    created = client.post(
        "/api/v1/patients/evolutions",
        headers=dentist_headers,
        json={"patient_id": patient.id, "description": "Evolução própria"},
    )
    assert created.status_code == 201, created.text

    db_session.delete(appointment)
    db_session.commit()

    record = client.get(
        f"/api/v1/patients/{patient.id}/record",
        headers=dentist_headers,
    )
    assert record.status_code == 200, record.text
    evolutions = client.get(
        f"/api/v1/patients/{patient.id}/evolutions",
        headers=dentist_headers,
    )
    assert evolutions.status_code == 200, evolutions.text
    assert [item["id"] for item in evolutions.json()] == [created.json()["id"]]

    unrelated_headers = clinical_auth_headers(client, other_user.email)
    assert client.get(
        f"/api/v1/patients/{patient.id}/record",
        headers=unrelated_headers,
    ).status_code == 403
    assert client.get(
        f"/api/v1/patients/{patient.id}/evolutions",
        headers=unrelated_headers,
    ).status_code == 403

import logging

from tests.conftest import auth_headers


def test_health_check_returns_ok(client):
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"


def test_validation_logs_do_not_include_submitted_values(
    client,
    receptionist_user,
    caplog,
):
    sensitive_marker = "validation-input-must-not-be-logged"
    caplog.set_level(logging.INFO, logger="dental_clinic_api.errors")
    response = client.post(
        "/api/v1/patients",
        headers=auth_headers(client, receptionist_user.email),
        json={"cpf": sensitive_marker},
    )

    assert response.status_code == 422
    assert sensitive_marker not in caplog.text

from sqlalchemy.orm import Session

from app.common.exceptions import (
    ConflictError,
    ForbiddenError,
    UnauthorizedError,
    ValidationAppError,
)
from app.security.auth import create_clinical_records_token
from app.security.hashing import hash_password, verify_password
from app.security.roles import Role
from app.users.models import User


def _dentist_profile(user: User):
    if user.role is not Role.DENTIST or user.dentist is None:
        raise ForbiddenError("Apenas dentistas com cadastro profissional podem acessar prontuários.")
    return user.dentist


def get_clinical_access_status(user: User) -> bool:
    dentist = _dentist_profile(user)
    return dentist.clinical_access_password_hash is not None


def set_clinical_access_password(
    db: Session,
    user: User,
    *,
    account_password: str,
    clinical_password: str,
) -> None:
    dentist = _dentist_profile(user)
    if not verify_password(account_password, user.password_hash):
        raise UnauthorizedError("Senha da conta inválida.")
    if account_password == clinical_password:
        raise ValidationAppError(
            "A senha clínica deve ser diferente da senha da conta."
        )

    dentist.clinical_access_password_hash = hash_password(clinical_password)
    dentist.clinical_access_version += 1
    db.commit()


def unlock_clinical_access(user: User, clinical_password: str) -> str:
    dentist = _dentist_profile(user)
    password_hash = dentist.clinical_access_password_hash
    if password_hash is None:
        raise ConflictError("Configure sua senha clínica antes de acessar prontuários.")
    if not verify_password(clinical_password, password_hash):
        raise UnauthorizedError("Senha clínica inválida.")

    return create_clinical_records_token(user)

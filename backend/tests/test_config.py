import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_settings_require_a_nonempty_secret():
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(SECRET_KEY="", ENVIRONMENT="development")


def test_settings_reject_known_development_secret_outside_tests():
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(
            SECRET_KEY="INSECURE-DEV-ONLY-CHANGE-ME",
            ENVIRONMENT="development",
        )


@pytest.mark.parametrize(
    ("secret_key", "debug"),
    [
        ("INSECURE-DEV-ONLY-CHANGE-ME", False),
        ("too-short", False),
        ("A" * 32, True),
    ],
)
def test_production_settings_reject_unsafe_secret_or_debug(secret_key, debug):
    with pytest.raises(ValidationError):
        Settings(
            SECRET_KEY=secret_key,
            ENVIRONMENT="production",
            DEBUG=debug,
        )


def test_production_settings_accept_strong_secret_and_disabled_debug():
    settings = Settings(
        SECRET_KEY="A" * 64,
        ENVIRONMENT="production",
        DEBUG=False,
    )

    assert settings.is_production

"""
Configurações centrais da aplicação.

Todas as configurações sensíveis (segredos, credenciais, URLs de banco) DEVEM
vir exclusivamente de variáveis de ambiente. Nunca hardcode segredos aqui.
"""
from functools import lru_cache
from typing import Annotated, List, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """
    Settings da aplicação, carregadas de variáveis de ambiente (ou de um
    arquivo .env em desenvolvimento). Ver .env.example para a lista completa
    de variáveis suportadas.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # --- Ambiente -----------------------------------------------------
    ENVIRONMENT: Literal["development", "test", "production"] = "development"
    APP_NAME: str = "Dental Clinic API"
    API_V1_PREFIX: str = "/api/v1"
    DEBUG: bool = False

    # Exemplo PostgreSQL:
    # postgresql+psycopg://user:password@host:5432/database
    DATABASE_URL: str = Field(
        default="postgresql+psycopg://clinic_app:change_me@127.0.0.1:5432/clinic_management",
    )

    # --- Segurança / JWT --------------------------------------------------
    SECRET_KEY: str = Field(default="")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 dias

    # --- CORS ---------------------------------------------------------
    # Aceita string separada por vírgula via env var (ex.: CORS_ORIGINS=
    # http://localhost:3000,http://localhost:5173). NoDecode evita que o
    # pydantic-settings tente fazer parse como JSON antes do validador
    # abaixo rodar (o que quebraria em valores vazios ou não-JSON).
    CORS_ORIGINS: Annotated[List[str], NoDecode] = Field(default_factory=list)

    # --- Rate limiting (usado pelos endpoints sensíveis) -----------------
    LOGIN_RATE_LIMIT: str = "5/minute"

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _split_cors(cls, v):
        if isinstance(v, str):
            if not v.strip():
                return []
            return [origin.strip() for origin in v.split(",") if origin.strip()]
        return v

    @model_validator(mode="after")
    def validate_security_settings(self):
        if not self.SECRET_KEY.strip():
            raise ValueError("SECRET_KEY deve ser definida.")
        if (
            self.SECRET_KEY == "INSECURE-DEV-ONLY-CHANGE-ME"
            and self.ENVIRONMENT != "test"
        ):
            raise ValueError("Defina uma SECRET_KEY exclusiva para este ambiente.")
        if self.is_production:
            if len(self.SECRET_KEY) < 32:
                raise ValueError(
                    "Em produção, SECRET_KEY deve ser única e ter ao menos 32 caracteres."
                )
            if self.DEBUG:
                raise ValueError("DEBUG deve estar desativado em produção.")
        return self

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()

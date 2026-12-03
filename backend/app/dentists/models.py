"""Modelo dos dados profissionais do dentista."""
import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.users.models import User


class Dentist(Base):
    __tablename__ = "dentists"
    __table_args__ = (
        UniqueConstraint("user_id", name="uq_dentists_user"),
        UniqueConstraint("cro_number", "cro_state", name="uq_dentists_cro"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    cro_number: Mapped[str] = mapped_column(String(30), nullable=False)
    cro_state: Mapped[str] = mapped_column(String(2), nullable=False)
    specialty: Mapped[str | None] = mapped_column(String(100), nullable=True)
    clinical_access_password_hash: Mapped[str | None] = mapped_column(
        String(255), nullable=True
    )
    clinical_access_version: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="0"
    )
    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    user: Mapped[User] = relationship(lazy="joined")

    @property
    def full_name(self) -> str:
        return self.user.full_name

    @property
    def is_active(self) -> bool:
        return self.user.is_active

"""Server-owned scope and explicit, default-off consent for cloud operations."""
import hashlib
import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    org: str = field(default_factory=lambda: os.getenv("AEGIS_ORG", "demo"))
    environment: str = field(default_factory=lambda: os.getenv("AEGIS_ENV", "simulation"))
    cloud: bool = field(default_factory=lambda: os.getenv("AEGIS_CLOUD", "").lower() == "true")
    hindsight: str = field(default_factory=lambda: os.getenv("HINDSIGHT_API_KEY", ""), repr=False)
    groq: str = field(default_factory=lambda: os.getenv("GROQ_API_KEY", ""), repr=False)
    model: str = "openai/gpt-oss-120b"
    strict: bool = False

    @classmethod
    def server(cls):
        """Explicit offline operation remains available for local rehearsal."""
        live = os.getenv("AEGIS_CLOUD", "").lower() == "true"
        # A typo or empty variable must not silently authorize local fallback.
        strict = live and os.getenv("AEGIS_REQUIRE_LIVE", "").strip().lower() != "false"
        return cls(cloud=live, strict=strict)

    @property
    def bank(self):
        scope = f"{self.org}\0{self.environment}".encode()
        return "aegis-" + hashlib.sha256(scope).hexdigest()[:24]

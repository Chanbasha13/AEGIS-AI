"""Server-owned scope and explicit, default-off consent for cloud operations."""
import hashlib
import os
import re
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]


def on_render() -> bool:
    return os.getenv("RENDER", "").lower() == "true" or "RENDER_EXTERNAL_HOSTNAME" in os.environ


if not on_render():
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
    render_host: str = ""
    demo_password: str = field(default="", repr=False)

    @classmethod
    def server(cls):
        """The deployment boundary is independent of provider keys and request headers."""
        password = os.getenv("AEGIS_DEMO_PASSWORD", "")
        if on_render():
            host = os.getenv("RENDER_EXTERNAL_HOSTNAME", "").lower()
            labels = host.split(".")
            if (len(host) > 253 or len(labels) < 2 or
                    not all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part) for part in labels)):
                raise RuntimeError("Render requires one valid RENDER_EXTERNAL_HOSTNAME.")
            if len(password.strip()) < 16:
                raise RuntimeError("Set a random AEGIS_DEMO_PASSWORD of at least 16 characters.")
            return cls(org="demo", environment="public-simulation", cloud=False, strict=False,
                       groq="", hindsight="", render_host=host, demo_password=password)
        live = os.getenv("AEGIS_CLOUD", "").lower() == "true"
        # A typo or empty variable must not silently authorize local fallback.
        strict = live and os.getenv("AEGIS_REQUIRE_LIVE", "").strip().lower() != "false"
        return cls(cloud=live, strict=strict, demo_password=password)

    @property
    def bank(self):
        scope = f"{self.org}\0{self.environment}".encode()
        return "aegis-" + hashlib.sha256(scope).hexdigest()[:24]

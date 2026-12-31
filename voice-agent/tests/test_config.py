"""Unit tests that do not require LiveKit or API keys."""

import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1] / "src"


def load_agent_module():
    # Avoid importing livekit if not installed in this environment
    path = ROOT / "agent.py"
    assert path.exists()
    text = path.read_text()
    assert 'AGENT_NAME = "lenory-voice"' in text
    assert "assemblyai.STT" in text
    assert "GROQ_API_KEY" in text
    assert "LenoryAssistant" in text
    assert "end_call" in text or "EndCallTool" in text


def test_agent_source_is_lenory_configured():
    load_agent_module()


def test_env_example_lists_required_keys():
    env = (Path(__file__).resolve().parents[1] / ".env.example").read_text()
    for key in ("ASSEMBLYAI_API_KEY", "LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "GROQ_API_KEY"):
        assert key in env

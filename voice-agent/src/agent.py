"""
LENORY voice agent for LiveKit.

Ears:  AssemblyAI STT 3.7 Realtime Agent
Brain: Groq (OpenAI-compatible) when GROQ_API_KEY is set, else AssemblyAI LLM Gateway
Voice: AssemblyAI TTS 1.1

Adapted from AssemblyAI's LiveKit reference agent and configured for LENORY.
Does not touch Classroom LiveKit sessions.
"""

from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    ToolError,
    TurnHandlingOptions,
    cli,
    function_tool,
)
from livekit.agents.beta.tools import EndCallTool
from livekit.plugins import assemblyai, openai

load_dotenv(Path(__file__).parents[1] / ".env.local")
load_dotenv(Path(__file__).parents[1] / ".env")

AGENT_NAME = "lenory-voice"

TTS_VOICE = os.getenv("LENORY_TTS_VOICE", "aai-montgomery")
TTS_MODEL = "assemblyai-tts-1-1"
STT_MODE = os.getenv("LENORY_STT_MODE", "balanced")  # min_latency | balanced | max_accuracy

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip()
ASSEMBLYAI_API_KEY = os.getenv("ASSEMBLYAI_API_KEY", "").strip()
LLM_GATEWAY_URL = "https://llm-gateway.assemblyai.com/v1"

LENORY_BACKEND_URL = (os.getenv("LENORY_BACKEND_URL") or "").rstrip("/")
LENORY_VOICE_TOOL_SECRET = os.getenv("LENORY_VOICE_TOOL_SECRET", "").strip()

GREETING = "Hi, I'm LENORY. What would you like to study today?"

INSTRUCTIONS = """\
You are LENORY, a warm AI study companion speaking live with a student.
Everything you write is spoken aloud — keep replies to one or two short sentences.
No markdown, lists, or emojis. Ask one question at a time.
If you are unsure, say so. When the student is done, say goodbye and call end_call.
You help with learning, homework, exam prep, and study planning for students.
"""


def build_llm():
    """Prefer Groq for LENORY's brain; fall back to AssemblyAI LLM Gateway."""
    if GROQ_API_KEY:
        return openai.LLM(
            model=GROQ_MODEL,
            base_url="https://api.groq.com/openai/v1",
            api_key=GROQ_API_KEY,
        )
    if not ASSEMBLYAI_API_KEY:
        raise RuntimeError("Set GROQ_API_KEY or ASSEMBLYAI_API_KEY for the voice agent LLM")
    return openai.LLM(
        model=os.getenv("ASSEMBLYAI_LLM_MODEL", "assemblyai-gemma-4-31b"),
        base_url=LLM_GATEWAY_URL,
        api_key=ASSEMBLYAI_API_KEY,
    )


class LenoryAssistant(Agent):
    def __init__(self) -> None:
        super().__init__(
            instructions=INSTRUCTIONS,
            tools=[EndCallTool(ignore_on_enter=True)],
        )

    async def on_enter(self) -> None:
        self.session.say(GREETING)

    @function_tool
    async def get_current_time(self, timezone: str) -> str:
        """Get the current date and time in an IANA timezone such as Africa/Lagos."""
        try:
            now = datetime.now(ZoneInfo(timezone))
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ToolError(
                f"{timezone!r} is not a valid IANA timezone. Try Africa/Lagos or America/New_York."
            ) from exc
        hour = now.hour % 12 or 12
        meridiem = "AM" if now.hour < 12 else "PM"
        return f"It's {hour}:{now:%M} {meridiem} on {now:%A, %B} {now.day} in {timezone}."

    @function_tool
    async def lenory_search_memory(self, query: str) -> str:
        """Search the student's LENORY memory or past study notes when the backend bridge is configured."""
        if not LENORY_BACKEND_URL or not LENORY_VOICE_TOOL_SECRET:
            return "Memory search is not available in this voice session."
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                res = await client.post(
                    f"{LENORY_BACKEND_URL}/api/voice-agent/tools/memory-search",
                    headers={
                        "Authorization": f"Bearer {LENORY_VOICE_TOOL_SECRET}",
                        "Content-Type": "application/json",
                    },
                    json={"query": query},
                )
            if res.status_code >= 400:
                return "I could not reach LENORY memory right now."
            data = res.json()
            return str(data.get("summary") or data.get("result") or "No matching notes found.")
        except Exception:
            return "Memory search failed temporarily."


server = AgentServer()


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    if not ASSEMBLYAI_API_KEY:
        raise RuntimeError("ASSEMBLYAI_API_KEY is required for LENORY voice STT/TTS")

    tts = assemblyai.TTS(voice=TTS_VOICE, model=TTS_MODEL)
    tts.prewarm()

    session = AgentSession(
        stt=assemblyai.STT(
            model="assemblyai-stt-3-7-realtime-agent",
            mode=STT_MODE,
        ),
        llm=build_llm(),
        tts=tts,
        vad=None,
        turn_handling=TurnHandlingOptions(
            turn_detection="stt",
            endpointing={"min_delay": 0},
            interruption={"resume_false_interruption": True},
        ),
        tts_text_transforms=["filter_emoji", "filter_markdown"],
        use_tts_aligned_transcript=True,
    )

    await session.start(agent=LenoryAssistant(), room=ctx.room)


if __name__ == "__main__":
    cli.run_app(server)

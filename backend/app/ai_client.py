"""
One small wrapper around the AI providers (Member 4).

Which AI is used: AI_PROVIDER in backend/.env ("claude" or "gemini").
If AI_PROVIDER is empty, the first provider that has a key is used (Gemini first).
Every caller must handle AIError and fall back to a non-AI answer.
"""
import json
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

KEYS = {"claude": "ANTHROPIC_API_KEY", "gemini": "GEMINI_API_KEY"}


class AIError(RuntimeError):
    pass


def provider():
    """Name of the AI that will be used, or None if no key is configured."""
    wanted = os.getenv("AI_PROVIDER", "").strip().lower()
    for name in ([wanted] if wanted in KEYS else ["gemini", "claude"]):
        if os.getenv(KEYS[name], "").strip():
            return name
    return None


def _claude(prompt, system, max_tokens, timeout):
    import anthropic

    client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY").strip(), timeout=timeout)
    message = client.messages.create(
        model=os.getenv("CLAUDE_MODEL", "claude-sonnet-5-5"),
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": prompt}],
    )
    return "".join(block.text for block in message.content if block.type == "text")


def _gemini(prompt, system, max_tokens, timeout, schema=None):
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=os.getenv("GEMINI_API_KEY").strip(),
                          http_options=types.HttpOptions(timeout=timeout * 1000))
    model = os.getenv("GEMINI_MODEL", "").strip() or "gemini-2.5-flash"
    response = client.models.generate_content(
        model=model,
        contents=prompt,
        config=types.GenerateContentConfig(system_instruction=system, max_output_tokens=max_tokens,
                                           temperature=0.3,
                                           # 2.5 Flash spends max_output_tokens on "thinking" first, which cut answers off.
                                           thinking_config=types.ThinkingConfig(thinking_budget=0)
                                           if "2.5-flash" in model else None,
                                           response_mime_type="application/json" if schema else None,
                                           response_json_schema=schema),
    )
    if not response.text:
        raise AIError("gemini returned no text")
    return response.text


def ask(prompt, system="", max_tokens=2000, timeout=60):
    """Send one prompt. Returns (provider_name, text) or raises AIError."""
    name = provider()
    if name is None:
        raise AIError("No AI key configured")
    try:
        text = (_claude if name == "claude" else _gemini)(prompt, system, max_tokens, timeout)
    except Exception as exc:  # network, credit/quota, wrong key, timeout ...
        raise AIError(f"{name} failed: {exc}") from exc
    return name, text


def _claude_json(prompt, system, schema, max_tokens, timeout):
    """Claude structured outputs: the answer is guaranteed to be JSON that matches `schema`."""
    import anthropic

    client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY").strip(), timeout=timeout)
    message = client.messages.create(
        model=os.getenv("CLAUDE_MODEL", "claude-sonnet-5-5"),
        max_tokens=max_tokens,
        system=system,
        output_config={"format": {"type": "json_schema", "schema": schema}},
        messages=[{"role": "user", "content": prompt}],
    )
    if message.stop_reason == "max_tokens":
        raise AIError("answer was cut off (max_tokens)")
    if message.stop_reason == "refusal":
        raise AIError("model refused")
    text = "".join(block.text for block in message.content if block.type == "text")
    return json.loads(text)


def ask_json(prompt, schema, system="", max_tokens=8000, timeout=90):
    """Like ask(), but returns (provider_name, dict) that follows `schema`."""
    name = provider()
    if name is None:
        raise AIError("No AI key configured")
    try:
        if name == "claude":
            return name, _claude_json(prompt, system, schema, max_tokens, timeout)
        return name, parse_json(_gemini(prompt, system, max_tokens, timeout, schema))
    except AIError:
        raise
    except Exception as exc:  # network, credit/quota, wrong key, timeout, bad JSON ...
        raise AIError(f"{name} failed: {exc}") from exc


def parse_json(text):
    """Read JSON from an AI answer, even if it is wrapped in ```json ... ```."""
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1].rsplit("```", 1)[0]
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise AIError("AI answer contained no JSON")
    return json.loads(text[start:end + 1])

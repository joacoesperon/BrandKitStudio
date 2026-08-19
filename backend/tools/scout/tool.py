from fastapi import APIRouter

from backend.core.base_tool import BaseTool
from backend.tools.scout.router import router as scout_router
from backend.config import BRAND_DIR, ANTHROPIC_API_KEY


class ScoutTool(BaseTool):
    @property
    def id(self) -> str:
        return "scout"

    @property
    def name(self) -> str:
        return "Scout"

    @property
    def description(self) -> str:
        return "Organic content strategist — generates Instagram post briefs with AI."

    @property
    def icon(self) -> str:
        return "bot"

    @property
    def router(self) -> APIRouter:
        return scout_router

    async def health_check(self) -> dict:
        if not ANTHROPIC_API_KEY:
            return {"ready": False, "reason": "ANTHROPIC_API_KEY not set in .env"}
        avatars_file = BRAND_DIR / "data" / "avatars.json"
        if not avatars_file.exists():
            return {"ready": False, "reason": "avatars.json not found"}
        scout_prompt = BRAND_DIR / "scout-prompt.md"
        if not scout_prompt.exists():
            return {"ready": False, "reason": "scout-prompt.md not found — create it in the Brand tool"}
        return {"ready": True}


tool = ScoutTool()

from fastapi import HTTPException

from backend.config import DEMO_MODE


def require_live_mode():
    """FastAPI dependency that blocks endpoints which spend API credits or write
    to real external accounts when the app is running in DEMO_MODE."""
    if DEMO_MODE:
        raise HTTPException(
            status_code=403,
            detail="Demo mode: generation is disabled on this public deployment. "
                   "Clone the repo and add your own API keys to try it for real.",
        )

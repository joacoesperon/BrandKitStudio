from pathlib import Path
from dotenv import load_dotenv
import os

# Project root is the parent of backend/
PROJECT_ROOT = Path(__file__).resolve().parent.parent

# Load .env from project root
load_dotenv(PROJECT_ROOT / ".env")

BRAND_DIR = PROJECT_ROOT / "brand"
OUTPUTS_DIR = PROJECT_ROOT / "outputs"

FAL_KEY = os.environ.get("FAL_KEY", "")
ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")
TOKEN_SYSTEM_USER = os.environ.get("TOKEN_SYSTEM_USER", "")
IG_USER_ID = os.environ.get("IG_USER_ID", "")

# Comma-separated list of origins allowed to call the API (CORS)
ALLOWED_ORIGINS = [
    o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()
]

# When true, generate/run/publish/launch endpoints are disabled (used for the public demo)
DEMO_MODE = os.environ.get("DEMO_MODE", "false").lower() == "true"

# Ensure directories exist
BRAND_DIR.mkdir(exist_ok=True)
(BRAND_DIR / "product-images").mkdir(exist_ok=True)
OUTPUTS_DIR.mkdir(exist_ok=True)
(OUTPUTS_DIR / "static_ads").mkdir(exist_ok=True)
(OUTPUTS_DIR / "concept_ads").mkdir(exist_ok=True)
(OUTPUTS_DIR / "scout").mkdir(exist_ok=True)
(OUTPUTS_DIR / "meta_ads").mkdir(exist_ok=True)
(OUTPUTS_DIR / "carousels").mkdir(exist_ok=True)


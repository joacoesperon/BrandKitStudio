import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

from backend.config import ALLOWED_ORIGINS, BRAND_DIR, OUTPUTS_DIR
from backend.core.registry import ToolRegistry


@asynccontextmanager
async def lifespan(app: FastAPI):
    from backend.tools.carousels.scheduler import run_forever
    task = asyncio.create_task(run_forever())
    yield
    task.cancel()


app = FastAPI(title="Brandkit Studio", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve brand assets (product images, reference ads, etc.)
app.mount("/files", StaticFiles(directory=str(BRAND_DIR)), name="brand_files")
# Serve tool outputs (generated images, scout briefs, etc.)
app.mount("/outputs", StaticFiles(directory=str(OUTPUTS_DIR)), name="tool_outputs")

# Discover and register all tools
registry = ToolRegistry()
registry.discover_tools()
for t in registry.tools:
    app.include_router(t.router, prefix=f"/api/tools/{t.id}", tags=[t.name])


@app.get("/api/tools")
async def list_tools():
    return await registry.list_tools()


@app.get("/api/health")
async def health():
    return {"status": "ok"}

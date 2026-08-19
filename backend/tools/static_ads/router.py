import asyncio
import json
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect

from backend.config import BRAND_DIR, OUTPUTS_DIR
from backend.core.demo_guard import require_live_mode
from backend.tools.static_ads.schemas import (
    BuildStaticPromptRequest,
    GenerateRequest,
    GenerateJobStatus,
    OutputFolder,
    ParseStaticPromptsRequest,
    PromptInfo,
    SavePromptsRequest,
    TemplateInfo,
    TemplateResult,
)
from backend.tools.static_ads.service import StaticAdService

router = APIRouter()

# In-memory job store (single user, no persistence needed)
jobs: dict[str, GenerateJobStatus] = {}
job_queues: dict[str, asyncio.Queue] = {}


def _parse_templates() -> list[TemplateInfo]:
    """Build the template list from the single source of truth: static-ads-prompts.json."""
    prompts_file = BRAND_DIR / "data" / "static-ads-prompts.json"
    if not prompts_file.exists():
        return []

    data = json.loads(prompts_file.read_text(encoding="utf-8"))
    templates = []
    for p in data.get("prompts", []):
        name = (p.get("template_name", "") or "").replace("-", " ").strip().title()
        templates.append(TemplateInfo(
            number=p["template_number"],
            name=name or f"Template {p['template_number']}",
            description=p.get("notes", ""),
            aspect_ratio=p.get("aspect_ratio", "1:1"),
        ))

    templates.sort(key=lambda t: t.number)
    return templates


@router.get("/brand-dna")
async def get_brand_dna():
    """Read brand DNA document."""
    dna_file = BRAND_DIR / "brand-dna.md"
    if not dna_file.exists():
        return {"exists": False, "content": ""}
    return {"exists": True, "content": dna_file.read_text(encoding="utf-8")}


@router.get("/templates", response_model=list[TemplateInfo])
async def list_templates():
    """List all available ad templates."""
    return _parse_templates()


@router.get("/prompts", response_model=list[PromptInfo])
async def list_prompts():
    """List generated prompts from prompts.json."""
    prompts_file = BRAND_DIR / "data" / "static-ads-prompts.json"
    if not prompts_file.exists():
        return []
    data = json.loads(prompts_file.read_text(encoding="utf-8"))
    return [PromptInfo(**p) for p in data.get("prompts", [])]


_TEMPLATE_ARCHETYPES = [
    "headline (a single bold text-driven claim)",
    "offer-promotion (leads with the deal/offer)",
    "features-benefits (a short list of concrete benefits)",
    "bullet-points (scannable list format)",
    "testimonial (a customer quote, UGC-style)",
    "social-proof (stats, ratings, review cards)",
    "us-vs-them (a before/after or comparison split)",
    "benefit-checklist (checkmarked list answering objections)",
    "how-it-works (numbered steps)",
    "bold-statement (pure typography, one striking line)",
]


@router.post("/build-prompt")
async def build_static_prompt(body: BuildStaticPromptRequest):
    """Build a prompt for Claude to write a batch of image-generation ad prompts for this brand."""
    dna_file = BRAND_DIR / "brand-dna.md"
    brand_context = dna_file.read_text(encoding="utf-8") if dna_file.exists() else ""

    n = max(1, min(body.num_templates, 20))
    extra_context = f"\nAdditional context: {body.context}" if body.context else ""
    archetypes = "\n".join(f"- {a}" for a in _TEMPLATE_ARCHETYPES)

    prompt = f"""You are an art director writing image-generation prompts for static Facebook/Instagram ads, for the fal.ai nano-banana model.

BRAND CONTEXT (voice, visual system, products, pricing):
{brand_context}{extra_context}

Your task: write {n} complete, ready-to-run image-generation prompts for this brand, each a genuinely different ad format. Pull from (but aren't limited to) these archetypes — pick a varied mix, don't reuse the same one twice:
{archetypes}

Each prompt must be a SINGLE self-contained paragraph that fully specifies:
1. The brand's visual style (colors, fonts, mood — from the brand context above; repeat it at the start of every prompt, the model has no memory between images)
2. The exact layout/composition (what's on top, what's in the middle, what's at the bottom)
3. Any on-image text, written out VERBATIM in quotes — never "a headline about X", always the actual words
4. The aspect ratio to use

BAD prompt (do not write like this): "A clean checklist ad in the brand colors, minimalist, Apple-style. Mood: confidence." — no scene, no verbatim text, no layout. The model would have to guess everything.

GOOD prompt (write like this): "[brand visual style]. Create: a checklist ad on a [color] background. Top third: bold headline reading '[exact headline text]'. Below it, four lines with checkmark icons: '[exact line 1]', '[exact line 2]', '[exact line 3]', '[exact line 4]'. Bottom: a product shot centered. [aspect ratio] aspect ratio."

OUTPUT FORMAT — Return ONLY a valid JSON array with this exact structure (no markdown, no explanation):
[
  {{
    "template_number": 1,
    "template_name": "short-kebab-case-name",
    "prompt": "the complete self-contained image-generation prompt described above",
    "aspect_ratio": "4:5",
    "needs_product_images": false,
    "notes": "one short sentence on what this template tests or is for"
  }}
]

Rules:
- template_number must be sequential starting at 1
- aspect_ratio must be one of: "1:1", "4:5", "9:16"
- needs_product_images is true only if the prompt explicitly composites a real product photo (rare — most prompts should describe everything the model needs to generate, so this should usually be false)
- Generate exactly {n} templates, each visually and structurally different from the others"""

    return {"prompt": prompt, "char_count": len(prompt)}


@router.post("/parse-prompts")
async def parse_static_prompts(body: ParseStaticPromptsRequest):
    """Validate and parse the ad-prompt JSON pasted from Claude."""
    raw = body.raw.strip()
    if raw.startswith("```"):
        lines = raw.splitlines()
        raw = "\n".join(lines[1:-1] if lines[-1] == "```" else lines[1:])

    try:
        data = json.loads(raw)
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=422, detail=f"Invalid JSON: {e}")

    if not isinstance(data, list):
        raise HTTPException(status_code=422, detail="Expected a JSON array of prompts")

    required = {"template_name", "prompt"}
    parsed: list[PromptInfo] = []
    for i, item in enumerate(data):
        missing = required - set(item.keys())
        if missing:
            raise HTTPException(
                status_code=422,
                detail=f"Prompt at index {i} missing fields: {', '.join(missing)}"
            )
        parsed.append(PromptInfo(
            template_number=item.get("template_number", i + 1),
            template_name=item["template_name"],
            prompt=item["prompt"],
            aspect_ratio=item.get("aspect_ratio", "1:1"),
            needs_product_images=item.get("needs_product_images", False),
            notes=item.get("notes", ""),
        ))

    return {"prompts": parsed, "count": len(parsed)}


@router.post("/prompts", response_model=list[PromptInfo])
async def save_prompts(body: SavePromptsRequest):
    """Replace static-ads-prompts.json with a new set of templates (e.g. after an AI-assisted rewrite for a new brand)."""
    prompts_file = BRAND_DIR / "data" / "static-ads-prompts.json"
    prompts_file.parent.mkdir(parents=True, exist_ok=True)

    brand_name = ""
    dna_file = BRAND_DIR / "data" / "brand-dna.json"
    if dna_file.exists():
        brand_name = json.loads(dna_file.read_text(encoding="utf-8")).get("overview", {}).get("name", "")

    payload = {
        "brand": brand_name,
        "product": "",
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "prompts": [p.model_dump() for p in body.prompts],
    }
    prompts_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return body.prompts


@router.post("/generate", dependencies=[Depends(require_live_mode)])
async def start_generation(req: GenerateRequest):
    """Start an image generation job."""
    job_id = str(uuid.uuid4())[:8]
    queue: asyncio.Queue = asyncio.Queue()
    job_queues[job_id] = queue

    # Load prompts
    prompts_file = BRAND_DIR / "data" / "static-ads-prompts.json"
    if not prompts_file.exists():
        return {"error": "prompts.json not found. Run Phase 2 first."}

    data = json.loads(prompts_file.read_text(encoding="utf-8"))
    prompts = data.get("prompts", [])

    if req.templates:
        prompts = [p for p in prompts if p["template_number"] in req.templates]

    if not prompts:
        return {"error": "No prompts matched the selected templates."}

    cost_per_image = {"0.5K": 0.06, "1K": 0.08, "2K": 0.12, "4K": 0.16}
    total_images = len(prompts) * req.num_images
    estimated_cost = total_images * cost_per_image.get(req.resolution, 0.08)

    job = GenerateJobStatus(
        job_id=job_id,
        status="queued",
        total_templates=len(prompts),
        completed_templates=0,
        estimated_cost=estimated_cost,
        started_at=datetime.now(),
    )
    jobs[job_id] = job

    # Run generation in background
    service = StaticAdService(BRAND_DIR)
    asyncio.create_task(
        _run_generation(job_id, service, prompts, req, queue)
    )

    return {"job_id": job_id, "total_templates": len(prompts), "estimated_cost": estimated_cost}


async def _run_generation(
    job_id: str,
    service: StaticAdService,
    prompts: list[dict],
    req: GenerateRequest,
    queue: asyncio.Queue,
):
    """Background task that runs the image generation pipeline."""
    job = jobs[job_id]
    job.status = "running"

    async def emit(msg: dict):
        job.messages.append(msg)
        await queue.put(msg)

    await emit({"type": "status", "status": "running"})

    for i, prompt_data in enumerate(prompts):
        num = prompt_data["template_number"]
        name = prompt_data["template_name"]
        job.current_template = f"#{num:02d} — {name}"

        await emit({
            "type": "progress",
            "template_number": num,
            "template_name": name,
            "index": i + 1,
            "total": len(prompts),
            "message": f"Generating #{num:02d} — {name}...",
        })

        try:
            result = await asyncio.to_thread(
                service.generate_single,
                prompt_data,
                resolution=req.resolution,
                num_images=req.num_images,
                output_format=req.output_format,
            )

            template_result = TemplateResult(
                template_number=num,
                template_name=name,
                folder=result["folder"],
                images=result["images"],
                status="success",
                time=result["time"],
            )
            job.results.append(template_result)
            job.completed_templates = i + 1

            await emit({
                "type": "template_done",
                "template_number": num,
                "template_name": name,
                "folder": result["folder"],
                "images": result["image_files"],
                "time": result["time"],
            })

        except Exception as e:
            template_result = TemplateResult(
                template_number=num,
                template_name=name,
                folder=f"{num:02d}-{name}",
                images=0,
                status=f"error: {e}",
                time=0,
            )
            job.results.append(template_result)
            job.completed_templates = i + 1

            await emit({
                "type": "template_error",
                "template_number": num,
                "template_name": name,
                "error": str(e),
            })

    # Generate gallery
    try:
        service.generate_gallery(prompts, job.results)
    except Exception:
        pass

    job.status = "completed"
    job.current_template = None
    await emit({"type": "status", "status": "completed", "results": [r.model_dump() for r in job.results]})
    job_queues.pop(job_id, None)  # cleanup queue only after job is fully done


@router.get("/jobs/{job_id}", response_model=GenerateJobStatus)
async def get_job_status(job_id: str):
    """Poll job status."""
    if job_id not in jobs:
        return GenerateJobStatus(job_id=job_id, status="not_found", total_templates=0, completed_templates=0)
    return jobs[job_id]


@router.websocket("/ws/{job_id}")
async def websocket_progress(websocket: WebSocket, job_id: str):
    """WebSocket endpoint for real-time generation progress. Supports reconnection."""
    await websocket.accept()

    job = jobs.get(job_id)
    if not job:
        await websocket.send_json({"type": "error", "message": "Job not found"})
        await websocket.close()
        return

    # Replay message history so reconnecting clients catch up
    for msg in job.messages:
        await websocket.send_json(msg)

    # If job already finished, nothing more to stream
    if job.status in ("completed", "failed"):
        await websocket.close()
        return

    queue = job_queues.get(job_id)
    if not queue:
        await websocket.close()
        return

    try:
        while True:
            msg = await queue.get()
            await websocket.send_json(msg)
            if msg.get("type") == "status" and msg.get("status") in ("completed", "failed"):
                break
    except WebSocketDisconnect:
        pass  # client navigated away — don't clean up queue, job keeps running


@router.get("/outputs", response_model=list[OutputFolder])
async def list_outputs():
    """List all generated output folders with their images."""
    outputs_dir = OUTPUTS_DIR / "static_ads"
    if not outputs_dir.exists():
        return []

    result = []
    image_exts = {".png", ".jpg", ".jpeg", ".webp"}
    for folder in sorted(outputs_dir.iterdir()):
        if not folder.is_dir():
            continue
        # Parse folder name like "01-headline"
        parts = folder.name.split("-", 1)
        if len(parts) != 2 or not parts[0].isdigit():
            continue

        images = sorted(
            f.name for f in folder.iterdir() if f.suffix.lower() in image_exts
        )
        if images:
            result.append(OutputFolder(
                folder=folder.name,
                template_number=int(parts[0]),
                template_name=parts[1],
                images=images,
            ))

    return result

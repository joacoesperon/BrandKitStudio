import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronLeft as ArrowLeft,
  ChevronRight as ArrowRight,
  Copy,
  Download,
  FileText,
  Film,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Star,
  Trash2,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  deleteReelOutput,
  fetchDirectorFileReels,
  fetchDirectorFiles,
  fetchMascotRefs,
  fetchReelOutput,
  fetchReelOutputs,
  fetchReelsPricing,
  previewReelImagePrompt,
  previewReelVideoPrompt,
  publishReelToInstagram,
  renderReelFinal,
  setReelFavorite,
} from '../lib/api';
import type {
  MascotRef,
  ReelBrief,
  ReelOutput,
  ReelsPricing,
  SceneVersion,
} from '../lib/api';
import { useReelJobs } from '../context/ReelJobsContext';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';

type Tab = 'new' | 'publish' | 'history';

const ASPECT_OPTIONS = [
  { value: '9:16', label: '9:16 (reel)' },
  { value: '16:9', label: '16:9 (landscape)' },
];

function dateFromFilename(filename: string): string {
  const m = filename.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function fmtMoney(n: number): string {
  return `$${n.toFixed(2)}`;
}

interface SceneFormState {
  number: number;
  setting: string;
  expression: string;
  toneId: string;
  dialogue: string;
  animationHint: string;
  aspectRatio: string;
  extraImagePrompt: string;
  refFilename: string;  // which mascot ref to use as the edit base (empty = auto-resolve)
  // prompt overrides (E1)
  imagePromptOverride: string;  // empty = use auto-built; non-empty = override sent to nano-banana
  videoPromptOverride: string;  // empty = use auto-built; non-empty = override sent to Veo
  // toggle for the auto_fix Veo flag (E2)
  autoFix: boolean;
  noSubtitles: boolean;
  continuationMode: boolean;  // scenes 2+: extend-video from previous scene instead of I2V
  // originals (so we can reset)
  originalSetting: string;
  originalExpression: string;
  originalToneId: string;
  originalDialogue: string;
  originalAnimationHint: string;
  // versions
  versions: SceneVersion[];
  currentVersion: number | null;
  favoriteVersion: number | null;
  error: string | null;
}

function initialSceneState(s: ReelBrief['scenes'][number]): SceneFormState {
  return {
    number: s.number,
    setting: s.setting,
    expression: s.expression,
    toneId: s.tone_id,
    dialogue: s.dialogue,
    animationHint: s.animation_hint,
    aspectRatio: '9:16',
    extraImagePrompt: '',
    refFilename: '',
    imagePromptOverride: '',
    videoPromptOverride: '',
    autoFix: true,
    noSubtitles: true,
    continuationMode: s.continuation ?? false,
    originalSetting: s.setting,
    originalExpression: s.expression,
    originalToneId: s.tone_id,
    originalDialogue: s.dialogue,
    originalAnimationHint: s.animation_hint,
    versions: [],
    currentVersion: null,
    favoriteVersion: null,
    error: null,
  };
}

// ─── Prompt preview / edit (E1) ──────────────────────────────────────────────

function PromptPreview({
  label,
  override,
  buildPreview,
  onChange,
  deps,
}: {
  label: string;
  override: string;
  buildPreview: () => Promise<string>;
  onChange: (next: string) => void;
  deps: unknown[];
}) {
  const [open, setOpen] = useState(false);
  const [autoBuilt, setAutoBuilt] = useState<string>('');
  const [loading, setLoading] = useState(false);

  // Refresh the auto-built prompt whenever the inputs change (or the panel opens).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    buildPreview()
      .then((p) => { if (!cancelled) setAutoBuilt(p); })
      .catch(() => { if (!cancelled) setAutoBuilt(''); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ...deps]);

  const effective = override || autoBuilt;
  const isEdited = override.length > 0 && override !== autoBuilt;

  return (
    <details
      className="text-xs"
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground flex items-center gap-2">
        <span>{label}</span>
        {isEdited && <span className="text-yellow-500">· edited</span>}
        {loading && <Loader2 size={11} className="animate-spin" />}
      </summary>
      <div className="mt-2 space-y-1">
        <Textarea
          value={effective}
          onChange={(e) => onChange(e.target.value)}
          rows={6}
          className="text-xs font-mono"
          placeholder="Auto-built prompt will appear here once the panel opens."
        />
        <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
          {isEdited ? (
            <button
              onClick={() => onChange('')}
              className="flex items-center gap-1 hover:text-foreground underline"
            >
              <RotateCcw size={10} /> Reset to default
            </button>
          ) : (
            <span className="italic">Default — sent as-is unless you edit it.</span>
          )}
        </div>
      </div>
    </details>
  );
}

// ─── Scene card ──────────────────────────────────────────────────────────────

function SceneCard({
  scene,
  imageJobInFlight,
  videoJobInFlight,
  mascotRefs,
  defaultRefFilename,
  onChange,
  onGenerateImage,
  onAnimate,
  onToggleFavorite,
}: {
  scene: SceneFormState;
  imageJobInFlight: boolean;
  videoJobInFlight: boolean;
  mascotRefs: MascotRef[];
  defaultRefFilename: string;
  onChange: (patch: Partial<SceneFormState>) => void;
  onGenerateImage: () => void;
  onAnimate: (version: number | null) => void;
  onToggleFavorite: (v: number | null) => void;
}) {
  const currentIdx = scene.versions.findIndex((v) => v.version === scene.currentVersion);
  const currentVersion = currentIdx >= 0 ? scene.versions[currentIdx] : null;
  const canPrev = currentIdx > 0;
  const canNext = currentIdx >= 0 && currentIdx < scene.versions.length - 1;
  const isFavorite = currentVersion?.version === scene.favoriteVersion;
  const hasVideo = !!currentVersion?.video_url;
  const hasImage = !!currentVersion?.image_url;

  const fieldChanged = (orig: string, current: string) => orig !== current;
  const hasEdits =
    fieldChanged(scene.originalSetting, scene.setting) ||
    fieldChanged(scene.originalExpression, scene.expression) ||
    fieldChanged(scene.originalToneId, scene.toneId) ||
    fieldChanged(scene.originalDialogue, scene.dialogue) ||
    fieldChanged(scene.originalAnimationHint, scene.animationHint);

  const reset = () =>
    onChange({
      setting: scene.originalSetting,
      expression: scene.originalExpression,
      toneId: scene.originalToneId,
      dialogue: scene.originalDialogue,
      animationHint: scene.originalAnimationHint,
    });

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-muted-foreground">Scene {scene.number}</span>
          <span className="text-xs text-muted-foreground">8s</span>
        </div>
        {scene.versions.length > 0 && (
          <span className="flex items-center gap-1 text-xs text-green-500">
            <Check size={12} /> {scene.versions.length} {scene.versions.length === 1 ? 'version' : 'versions'}
          </span>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs text-muted-foreground">Setting</Label>
          {hasEdits && (
            <button
              onClick={reset}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground underline"
            >
              <RotateCcw size={11} /> Reset to Director
            </button>
          )}
        </div>
        <Textarea
          value={scene.setting}
          onChange={(e) => onChange({ setting: e.target.value })}
          rows={2}
          className="text-xs"
          placeholder="Where the mascot is..."
        />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div>
          <Label className="text-xs text-muted-foreground mb-1 block">Expression</Label>
          <Input
            value={scene.expression}
            onChange={(e) => onChange({ expression: e.target.value })}
            className="h-8 text-xs"
            placeholder="smug, panicked, ..."
          />
        </div>
        <div>
          <Label className="text-xs text-muted-foreground mb-1 block">Tone id</Label>
          <Input
            value={scene.toneId}
            onChange={(e) => onChange({ toneId: e.target.value })}
            className="h-8 text-xs"
            placeholder="deadpan, warm, ..."
          />
        </div>
        <div>
          <Label className="text-xs text-muted-foreground mb-1 block">Aspect</Label>
          <Select value={scene.aspectRatio} onValueChange={(v) => onChange({ aspectRatio: v })}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASPECT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value} className="text-xs">
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div>
        <Label className="text-xs text-muted-foreground mb-1 block">
          Dialogue (18-25 words){' '}
          <span className="text-[10px] opacity-70">
            · {scene.dialogue.trim().split(/\s+/).filter(Boolean).length} words
          </span>
        </Label>
        <Input
          value={scene.dialogue}
          onChange={(e) => onChange({ dialogue: e.target.value })}
          className="text-sm"
          placeholder="What the mascot says..."
        />
      </div>

      <div>
        <Label className="text-xs text-muted-foreground mb-1 block">Animation hint</Label>
        <Textarea
          value={scene.animationHint}
          onChange={(e) => onChange({ animationHint: e.target.value })}
          rows={2}
          className="text-xs"
        />
      </div>

      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Mascot reference (sent to nano-banana/edit)</Label>
        <select
          value={scene.refFilename}
          onChange={(e) => onChange({ refFilename: e.target.value })}
          className="w-full h-8 text-xs rounded-md border border-border bg-background px-2"
        >
          <option value="">
            Auto: {defaultRefFilename || '(none)'}
          </option>
          {mascotRefs.map((r) => (
            <option key={r.filename} value={r.filename}>
              {r.filename}{r.tag ? ` (${r.tag})` : ''}{r.is_base ? ' ★' : ''}
            </option>
          ))}
        </select>
        {(() => {
          const selectedFilename = scene.refFilename || defaultRefFilename;
          const selected = mascotRefs.find((r) => r.filename === selectedFilename);
          if (!selected) return null;
          return (
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <img
                src={selected.url}
                alt={selected.filename}
                className="w-10 h-10 object-contain rounded border border-border bg-black"
              />
              <span className="font-mono">{selected.filename}</span>
              {scene.refFilename === '' && <span className="text-[10px]">(auto)</span>}
            </div>
          );
        })()}
      </div>

      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Extra image prompt (optional)
        </summary>
        <Textarea
          value={scene.extraImagePrompt}
          onChange={(e) => onChange({ extraImagePrompt: e.target.value })}
          rows={2}
          className="text-xs mt-2"
          placeholder="Additional direction for nano-banana/edit"
        />
      </details>

      <PromptPreview
        label="Show image prompt (sent to nano-banana)"
        override={scene.imagePromptOverride}
        onChange={(v) => onChange({ imagePromptOverride: v })}
        buildPreview={() =>
          previewReelImagePrompt({
            setting: scene.setting,
            expression: scene.expression,
            extra_image_prompt: scene.extraImagePrompt,
          }).then((r) => r.prompt)
        }
        deps={[scene.setting, scene.expression, scene.extraImagePrompt]}
      />

      <PromptPreview
        label="Show video prompt (sent to Veo i2v)"
        override={scene.videoPromptOverride}
        onChange={(v) => onChange({ videoPromptOverride: v })}
        buildPreview={() =>
          previewReelVideoPrompt({
            dialogue: scene.dialogue,
            animation_hint: scene.animationHint,
            tone_id: scene.toneId,
          }).then((r) => r.prompt)
        }
        deps={[scene.dialogue, scene.animationHint, scene.toneId]}
      />

      <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={scene.autoFix}
          onChange={(e) => onChange({ autoFix: e.target.checked })}
          className="h-3 w-3"
        />
        <span>Veo auto_fix (rewrites prompt to dodge moderation; turn off if you want exact prompt)</span>
      </label>

      <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={scene.noSubtitles}
          onChange={(e) => onChange({ noSubtitles: e.target.checked })}
          className="h-3 w-3"
        />
        <span>No subtitles/captions in video (prevents Veo from generating text overlays)</span>
      </label>

      {scene.number > 1 && (
        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={scene.continuationMode}
            onChange={(e) => onChange({ continuationMode: e.target.checked })}
            className="h-3 w-3"
          />
          <span className={scene.continuationMode ? 'text-blue-400' : 'text-muted-foreground'}>
            Continuation mode — extend video from Scene {scene.number - 1} (no image needed)
          </span>
        </label>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button onClick={onGenerateImage} disabled={imageJobInFlight} size="sm" variant={hasImage ? 'outline' : 'default'}>
          {imageJobInFlight ? (
            <>
              <Loader2 size={14} className="animate-spin mr-2" />
              Image…
            </>
          ) : scene.versions.length > 0 ? (
            <>
              <RefreshCw size={14} className="mr-2" /> Regen image (~$0.10)
            </>
          ) : (
            <>
              <Sparkles size={14} className="mr-2" /> Generate image (~$0.10)
            </>
          )}
        </Button>
        {scene.continuationMode ? (
          <Button
            onClick={() => onAnimate(null)}
            disabled={videoJobInFlight}
            size="sm"
            variant={!hasVideo ? 'default' : 'outline'}
            title={`Extend video from Scene ${scene.number - 1} using Veo extend-video`}
          >
            {videoJobInFlight ? (
              <>
                <Loader2 size={14} className="animate-spin mr-2" />
                Continuing…
              </>
            ) : hasVideo ? (
              <>
                <RefreshCw size={14} className="mr-2" /> Re-continue (~$1.20)
              </>
            ) : (
              <>
                <Film size={14} className="mr-2" /> Continue video (~$1.20)
              </>
            )}
          </Button>
        ) : (
          <Button
            onClick={() => currentVersion && onAnimate(currentVersion.version)}
            disabled={videoJobInFlight || !hasImage}
            size="sm"
            variant={!hasVideo && hasImage ? 'default' : 'outline'}
            title={!hasImage ? 'Generate an image first' : hasVideo ? 'Re-animate this version (replaces the video)' : 'Animate the current image (Veo i2v)'}
          >
            {videoJobInFlight ? (
              <>
                <Loader2 size={14} className="animate-spin mr-2" />
                Animating…
              </>
            ) : hasVideo ? (
              <>
                <RefreshCw size={14} className="mr-2" /> Re-animate (~$1.20)
              </>
            ) : (
              <>
                <Video size={14} className="mr-2" /> Animate (~$1.20)
              </>
            )}
          </Button>
        )}
      </div>

      {scene.error && <p className="text-xs text-red-500">{scene.error}</p>}

      {currentVersion && (currentVersion.image_url || currentVersion.video_url) && (
        <div className="space-y-2">
          {currentVersion.video_url ? (
            <video
              src={currentVersion.video_url}
              controls
              playsInline
              className="w-full rounded border border-border bg-black"
            />
          ) : currentVersion.image_url ? (
            <>
              <a
                href={currentVersion.image_url}
                target="_blank"
                rel="noreferrer"
                className="block rounded border border-border bg-black overflow-hidden"
                title="Open full size in new tab"
              >
                <img
                  src={currentVersion.image_url}
                  alt={`Scene ${scene.number} v${currentVersion.version}`}
                  className="w-full h-auto block"
                />
              </a>
              <p className="text-[10px] text-muted-foreground italic">
                Image only. Click <strong>Animate</strong> when you're happy with it.
              </p>
            </>
          ) : null}

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => canPrev && onChange({ currentVersion: scene.versions[currentIdx - 1].version })}
                disabled={!canPrev}
              >
                <ArrowLeft size={14} />
              </Button>
              <span className="text-xs font-mono text-muted-foreground min-w-10 text-center">
                {currentIdx + 1} / {scene.versions.length}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => canNext && onChange({ currentVersion: scene.versions[currentIdx + 1].version })}
                disabled={!canNext}
              >
                <ArrowRight size={14} />
              </Button>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => onToggleFavorite(isFavorite ? null : currentVersion.version)}
                title={isFavorite ? 'Unset favorite' : 'Mark as favorite (used in final render)'}
              >
                <Star size={14} className={isFavorite ? 'fill-yellow-400 text-yellow-400' : ''} />
              </Button>
              {currentVersion.video_url ? (
                <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                  <a href={currentVersion.video_url} download={`scene_${scene.number}_v${currentVersion.version}.mp4`}>
                    <Download size={14} />
                  </a>
                </Button>
              ) : currentVersion.image_url ? (
                <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                  <a href={currentVersion.image_url} download={`scene_${scene.number}_v${currentVersion.version}.png`}>
                    <Download size={14} />
                  </a>
                </Button>
              ) : null}
            </div>
          </div>

          <div className="text-[10px] text-muted-foreground font-mono">
            v{currentVersion.version} · {currentVersion.aspect_ratio} · {currentVersion.expression} · {currentVersion.tone_id}
            {scene.favoriteVersion != null && (
              <span className="ml-2 text-yellow-500">★ Favorite v{scene.favoriteVersion}</span>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── Reel editor ─────────────────────────────────────────────────────────────

function ReelEditor({
  filename,
  reel,
  pricing,
  onBack,
}: {
  filename: string;
  reel: ReelBrief;
  pricing: ReelsPricing | null;
  onBack: () => void;
}) {
  const jobs = useReelJobs();
  const [scenes, setScenes] = useState<SceneFormState[]>(() =>
    reel.scenes.map(initialSceneState),
  );
  const [hashtags, setHashtags] = useState(reel.hashtags);
  const [caption, setCaption] = useState(reel.caption ?? '');
  const [finalUrl, setFinalUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [mascotRefs, setMascotRefs] = useState<MascotRef[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishCaption, setPublishCaption] = useState('');

  const date = dateFromFilename(filename);

  useEffect(() => {
    fetchMascotRefs().then(setMascotRefs).catch(() => setMascotRefs([]));
  }, []);

  // Compute the default ref for a given expression (mirror of backend resolve_ref logic)
  const resolveDefaultRef = (expression: string): string => {
    if (mascotRefs.length === 0) return '';
    const expr = (expression || '').trim().toLowerCase();
    const exprMatch = mascotRefs.find((r) => (r.tag || '').trim().toLowerCase() === expr);
    if (exprMatch) return exprMatch.filename;
    const baseMatch = mascotRefs.find((r) => r.is_base);
    if (baseMatch) return baseMatch.filename;
    return mascotRefs[0].filename;
  };

  useEffect(() => {
    setScenes(reel.scenes.map(initialSceneState));
    setHashtags(reel.hashtags);
    setCaption(reel.caption ?? '');
    setFinalUrl(null);
  }, [reel.number, reel.slug, reel.hashtags, reel.scenes, reel.caption]);

  // hydrate saved versions from disk
  useEffect(() => {
    if (!date) return;
    fetchReelOutput(date, reel.slug).then((out) => {
      if (!out) return;
      setFinalUrl(out.final_url);
      setScenes((prev) =>
        prev.map((s) => {
          const saved = out.scenes.find((x) => x.scene_number === s.number);
          if (!saved || saved.versions.length === 0) return s;
          const latest = saved.versions[saved.versions.length - 1];
          return {
            ...s,
            versions: saved.versions,
            currentVersion: latest.version,
            favoriteVersion: saved.favorite_version,
            aspectRatio: latest.aspect_ratio || s.aspectRatio,
          };
        }),
      );
    });
  }, [date, reel.slug]);

  // Watch global jobs context — pick up results/errors that completed while this view was unmounted
  useEffect(() => {
    setScenes((prev) =>
      prev.map((s) => {
        const imageKey = jobs.jobKey(filename, reel.slug, s.number, 'image');
        const videoKey = jobs.jobKey(filename, reel.slug, s.number, 'video');
        const imageJob = jobs.jobs[imageKey];
        const videoJob = jobs.jobs[videoKey];
        let next = s;
        // Propagate the most recent error from either job kind
        const latestError = videoJob?.lastError || imageJob?.lastError;
        if (latestError && s.error !== latestError) {
          next = { ...next, error: latestError };
        }
        // Merge any results not already in our local versions
        for (const job of [imageJob, videoJob]) {
          const result = job?.lastResult;
          if (!result) continue;
          const incoming = result.new_version;
          const matching = s.versions.find((v) => v.version === incoming.version);
          const alreadyHasIt =
            matching &&
            (!incoming.video_filename || matching.video_filename === incoming.video_filename);
          if (alreadyHasIt) continue;
          next = {
            ...next,
            versions: result.all_versions,
            currentVersion: incoming.version,
            favoriteVersion: result.favorite_version,
            error: null,
          };
        }
        return next;
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs.jobs, filename, reel.slug]);

  const updateScene = (number: number, patch: Partial<SceneFormState>) => {
    setScenes((prev) => prev.map((s) => (s.number === number ? { ...s, ...patch } : s)));
  };

  const generateImage = async (number: number) => {
    const scene = scenes.find((s) => s.number === number);
    if (!scene) return;
    updateScene(number, { error: null });

    await jobs.startGenerateImage(
      {
        filename,
        reel_number: reel.number,
        scene_number: number,
        setting: scene.setting,
        expression: scene.expression,
        aspect_ratio: scene.aspectRatio,
        extra_image_prompt: scene.extraImagePrompt || undefined,
        ref_filename: scene.refFilename || null,
        prompt_override: scene.imagePromptOverride || null,
        reel_slug: reel.slug,
      },
      (res) => {
        setScenes((prev) =>
          prev.map((s) =>
            s.number === number
              ? {
                  ...s,
                  versions: res.all_versions,
                  currentVersion: res.new_version.version,
                  favoriteVersion: res.favorite_version,
                  error: null,
                }
              : s,
          ),
        );
      },
    );
  };

  const animateScene = async (number: number, version: number | null) => {
    const scene = scenes.find((s) => s.number === number);
    if (!scene) return;
    updateScene(number, { error: null });

    let sourceVideoUrl: string | null = null;
    if (scene.continuationMode) {
      const prevScene = scenes.find((s) => s.number === number - 1);
      if (prevScene && prevScene.versions.length > 0) {
        const favVer = prevScene.favoriteVersion;
        const prevVer = favVer != null
          ? prevScene.versions.find((v) => v.version === favVer)
          : prevScene.versions[prevScene.versions.length - 1];
        sourceVideoUrl = prevVer?.fal_video_url ?? null;
      }
      if (!sourceVideoUrl) {
        updateScene(number, { error: `Scene ${number - 1} has no FAL video URL — animate Scene ${number - 1} first` });
        return;
      }
    }

    await jobs.startAnimate(
      {
        filename,
        reel_number: reel.number,
        scene_number: number,
        version: scene.continuationMode ? null : version,
        dialogue: scene.dialogue,
        animation_hint: scene.animationHint,
        tone_id: scene.toneId,
        aspect_ratio: scene.aspectRatio,
        prompt_override: scene.videoPromptOverride || null,
        auto_fix: scene.autoFix,
        no_subtitles: scene.noSubtitles,
        reel_slug: reel.slug,
        source_video_url: sourceVideoUrl,
      },
      (res) => {
        setScenes((prev) =>
          prev.map((s) =>
            s.number === number
              ? {
                  ...s,
                  versions: res.all_versions,
                  currentVersion: res.new_version.version,
                  favoriteVersion: res.favorite_version,
                  error: null,
                }
              : s,
          ),
        );
      },
    );
  };

  const generateAllImages = async () => {
    const missing = scenes.filter((s) => s.versions.length === 0);
    if (missing.length === 0) {
      toast.info('All scenes already have at least one image. Regenerate individually if you want.');
      return;
    }
    const cost = missing.length * (pricing?.image_per_scene ?? 0.10);
    if (!confirm(`Generate ${missing.length} scene images for ~${fmtMoney(cost)}? Each takes ~15-30s.`)) return;
    for (const s of missing) {
      await generateImage(s.number);
    }
  };

  const animateAllPending = async () => {
    const pending = scenes
      .map((s) => {
        const cur = s.versions.find((v) => v.version === s.currentVersion);
        return cur && cur.image_url && !cur.video_url ? { sceneNumber: s.number, version: cur.version } : null;
      })
      .filter((x): x is { sceneNumber: number; version: number } => x !== null);
    if (pending.length === 0) {
      toast.info('No image-only versions waiting to be animated.');
      return;
    }
    const cost = pending.length * (pricing?.video_per_scene ?? 1.20);
    if (!confirm(`Animate ${pending.length} scenes for ~${fmtMoney(cost)}? Each takes ~2-3 min (Veo).`)) return;
    for (const p of pending) {
      await animateScene(p.sceneNumber, p.version);
    }
  };

  const toggleFavorite = async (sceneNumber: number, version: number | null) => {
    if (!date) return;
    try {
      const info = await setReelFavorite(date, reel.slug, sceneNumber, version);
      updateScene(sceneNumber, { favoriteVersion: info.favorite_version });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error setting favorite');
    }
  };

  const renderFinal = async () => {
    if (!date) return;
    setRendering(true);
    try {
      const res = await renderReelFinal(date, reel.slug);
      setFinalUrl(`${res.final_url}?t=${Date.now()}`);
      toast.success('Final video rendered');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Render error');
    } finally {
      setRendering(false);
    }
  };

  const openPublish = () => {
    const defaultCaption = (caption + (hashtags ? `\n\n${hashtags}` : '')).trim();
    setPublishCaption(defaultCaption);
    setPublishOpen(true);
  };

  const handlePublish = async () => {
    if (!date) return;
    setPublishing(true);
    try {
      const res = await publishReelToInstagram(
        date,
        reel.slug,
        publishCaption || undefined,
      );
      toast.success(`Reel published (ID: ${res.post_id})`);
      setPublishOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error publishing');
    } finally {
      setPublishing(false);
    }
  };

  const copyCaptionAndHashtags = () => {
    const text = (caption + (hashtags ? `\n\n${hashtags}` : '')).trim();
    navigator.clipboard.writeText(text);
    toast.success('Caption + hashtags copied');
  };

  const allHaveVideo = scenes.every((s) =>
    s.versions.some((v) => v.video_url),
  );
  const someGenerated = scenes.some((s) => s.versions.length > 0);
  const missingImagesCost = pricing
    ? scenes.filter((s) => s.versions.length === 0).length * pricing.image_per_scene
    : 0;
  const animatableScenes = scenes.filter((s) => {
    const cur = s.versions.find((v) => v.version === s.currentVersion);
    return cur && cur.image_url && !cur.video_url;
  });
  const animatableCount = animatableScenes.length;
  const pendingAnimateCost = pricing ? animatableCount * pricing.video_per_scene : 0;
  const scenesWithVideo = scenes.filter((s) => s.versions.some((v) => v.video_url)).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ChevronLeft size={14} className="mr-1" /> Back to reels
        </Button>
        <div className="text-xs text-muted-foreground font-mono">
          Reel {reel.number} · {reel.slug}
        </div>
      </div>

      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs px-2 py-0.5 rounded border border-accent/40 text-accent">{reel.category}</span>
          <span className="text-xs text-muted-foreground">·</span>
          <span className="text-xs text-muted-foreground">{reel.avatar}</span>
          <span className="text-xs text-muted-foreground">·</span>
          <span className="text-xs text-muted-foreground">{reel.lever}</span>
          <span className="text-xs text-muted-foreground">·</span>
          <span className="text-xs text-muted-foreground">{reel.total_length}</span>
        </div>

        <div>
          <Label className="text-xs text-muted-foreground">Concept</Label>
          <p className="text-sm mt-1">{reel.concept}</p>
        </div>

        <div>
          <Label className="text-xs text-muted-foreground">Caption</Label>
          <Textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            rows={3}
            className="text-xs mt-1"
            placeholder="Instagram caption..."
          />
        </div>

        {reel.voice_direction && (
          <div>
            <Label className="text-xs text-muted-foreground">Voice direction</Label>
            <p className="text-xs text-muted-foreground mt-1 italic">{reel.voice_direction}</p>
          </div>
        )}

        <div>
          <Label className="text-xs text-muted-foreground">Hashtags</Label>
          <Textarea
            value={hashtags}
            onChange={(e) => setHashtags(e.target.value)}
            rows={2}
            className="text-xs font-mono mt-1"
          />
        </div>

        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="outline" onClick={copyCaptionAndHashtags}>
            <Copy size={14} className="mr-2" />
            Copy caption + hashtags
          </Button>
          {someGenerated && (
            <Button size="sm" variant="outline" onClick={renderFinal} disabled={rendering || !allHaveVideo}>
              {rendering ? <Loader2 size={14} className="animate-spin mr-2" /> : <Video size={14} className="mr-2" />}
              {rendering ? 'Rendering...' : allHaveVideo ? 'Render final video' : `Render (${scenesWithVideo}/${scenes.length} animated)`}
            </Button>
          )}
          {finalUrl && (
            <Button size="sm" variant="outline" asChild>
              <a href={finalUrl} download={`${reel.slug}.mp4`}>
                <Download size={14} className="mr-2" />
                Download final.mp4
              </a>
            </Button>
          )}
          {finalUrl && (
            <Button size="sm" onClick={openPublish} className="bg-pink-600 hover:bg-pink-500 text-white">
              <Send size={14} className="mr-2" />
              Publish to Instagram
            </Button>
          )}
        </div>

        {finalUrl && (
          <div className="mt-2">
            <video src={finalUrl} controls playsInline className="w-full max-w-sm rounded border border-border bg-black" />
          </div>
        )}

        {publishOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
            <div className="bg-background border border-border rounded-xl p-6 w-full max-w-lg space-y-4 shadow-xl">
              <h2 className="text-base font-semibold">Publish Reel to Instagram</h2>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Caption</label>
                <Textarea
                  value={publishCaption}
                  onChange={(e) => setPublishCaption(e.target.value)}
                  rows={5}
                  className="text-sm"
                />
              </div>
              <div className="flex gap-2 justify-end">
                <Button variant="outline" size="sm" onClick={() => setPublishOpen(false)} disabled={publishing}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handlePublish}
                  disabled={publishing}
                  className="bg-pink-600 hover:bg-pink-500 text-white"
                >
                  {publishing ? (
                    <><Loader2 size={14} className="animate-spin mr-2" />Publishing…</>
                  ) : (
                    <><Send size={14} className="mr-2" />Publish now</>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Card>

      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="text-sm font-medium">{scenes.length} scenes</span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={generateAllImages}>
            <Sparkles size={14} className="mr-2" />
            Generate all images (~{fmtMoney(missingImagesCost)})
          </Button>
          <Button size="sm" onClick={animateAllPending} disabled={animatableCount === 0}>
            <Video size={14} className="mr-2" />
            Animate all ({animatableCount}) (~{fmtMoney(pendingAnimateCost)})
          </Button>
        </div>
      </div>

      <div className={`grid gap-4 ${scenes.length === 1 ? 'grid-cols-1 max-w-md' : 'grid-cols-1 lg:grid-cols-2'}`}>
        {scenes.map((s) => {
          const imageKey = jobs.jobKey(filename, reel.slug, s.number, 'image');
          const videoKey = jobs.jobKey(filename, reel.slug, s.number, 'video');
          return (
            <SceneCard
              key={s.number}
              scene={s}
              imageJobInFlight={jobs.isGenerating(imageKey)}
              videoJobInFlight={jobs.isGenerating(videoKey)}
              mascotRefs={mascotRefs}
              defaultRefFilename={resolveDefaultRef(s.expression)}
              onChange={(patch) => updateScene(s.number, patch)}
              onGenerateImage={() => generateImage(s.number)}
              onAnimate={(v) => animateScene(s.number, v)}
              onToggleFavorite={(v) => toggleFavorite(s.number, v)}
            />
          );
        })}
      </div>
    </div>
  );
}

// ─── Reels list ──────────────────────────────────────────────────────────────

function ReelsList({
  reels,
  generatedMap,
  onSelect,
}: {
  reels: ReelBrief[];
  generatedMap: Record<string, number>;
  onSelect: (r: ReelBrief) => void;
}) {
  return (
    <div className="space-y-2">
      {reels.map((reel) => {
        const gen = generatedMap[reel.slug] ?? 0;
        return (
          <button
            key={reel.number}
            onClick={() => onSelect(reel)}
            className="w-full text-left p-4 rounded-lg border border-border hover:border-accent/40 hover:bg-muted/40 transition-colors"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono text-muted-foreground">Reel {reel.number}</span>
              <span className="text-xs text-muted-foreground">
                {gen > 0 ? (
                  <span className="text-green-500">{gen}/{reel.scenes.length} scenes generated</span>
                ) : (
                  `${reel.scenes.length} scenes · ${reel.total_length}`
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <span className="text-xs px-2 py-0.5 rounded border border-accent/40 text-accent">{reel.category}</span>
              <span className="text-xs text-muted-foreground">{reel.lever}</span>
            </div>
            <p className="text-sm text-foreground/80 line-clamp-2">{reel.concept || '(no concept)'}</p>
          </button>
        );
      })}
    </div>
  );
}

// ─── Publish ─────────────────────────────────────────────────────────────────

function PublishTab() {
  const [outputs, setOutputs] = useState<ReelOutput[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedOutput, setSelectedOutput] = useState<ReelOutput | null>(null);
  const [publishCaption, setPublishCaption] = useState('');
  const [publishLoading, setPublishLoading] = useState(false);

  useEffect(() => {
    fetchReelOutputs()
      .then((all) => setOutputs(all.filter((o) => !!o.final_url)))
      .finally(() => setLoading(false));
  }, []);

  const openReel = (o: ReelOutput) => {
    const caption = (o.concept + (o.hashtags ? `\n\n${o.hashtags}` : '')).trim();
    setPublishCaption(caption);
    setSelectedOutput(o);
  };

  const handlePublish = async () => {
    if (!selectedOutput) return;
    setPublishLoading(true);
    try {
      await publishReelToInstagram(
        selectedOutput.date,
        selectedOutput.reel_slug,
        publishCaption || undefined,
      );
      toast.success('Published to Instagram');
      setSelectedOutput(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error publishing');
    } finally {
      setPublishLoading(false);
    }
  };

  if (selectedOutput) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={() => setSelectedOutput(null)}>
            <ChevronLeft size={14} className="mr-1" /> Back to reels
          </Button>
          <div className="text-xs text-muted-foreground font-mono">
            {selectedOutput.date} · {selectedOutput.reel_slug}
          </div>
        </div>

        <Card className="p-4 space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-mono text-muted-foreground">{selectedOutput.date}</span>
            {selectedOutput.category && (
              <>
                <span className="text-xs text-muted-foreground">·</span>
                <span className="text-xs px-2 py-0.5 rounded border border-accent/40 text-accent">{selectedOutput.category}</span>
              </>
            )}
            {selectedOutput.lever && (
              <>
                <span className="text-xs text-muted-foreground">·</span>
                <span className="text-xs text-muted-foreground">{selectedOutput.lever}</span>
              </>
            )}
          </div>

          {selectedOutput.final_url && (
            <video
              src={selectedOutput.final_url}
              controls
              className="w-full max-w-xs rounded border border-border mx-auto block"
            />
          )}

          <div>
            <Label className="text-xs text-muted-foreground">Caption</Label>
            <Textarea
              value={publishCaption}
              onChange={(e) => setPublishCaption(e.target.value)}
              rows={5}
              className="text-sm mt-1"
              placeholder="Caption e hashtags..."
            />
          </div>

          <div className="flex justify-end">
            <Button
              onClick={handlePublish}
              disabled={publishLoading}
              className="bg-pink-500 hover:bg-pink-400 text-white"
            >
              {publishLoading ? (
                <Loader2 size={14} className="mr-2 animate-spin" />
              ) : (
                <Send size={14} className="mr-2" />
              )}
              {publishLoading ? 'Publishing…' : 'Publish now'}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground text-sm py-16">
        <Loader2 size={16} className="animate-spin" /> Loading...
      </div>
    );
  }

  if (outputs.length === 0) {
    return (
      <div className="text-center py-20 text-muted-foreground">
        <p className="text-lg mb-2">No reels rendered yet</p>
        <p className="text-sm">Generate and render reels in the "New" tab first.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {outputs.map((o) => (
        <Card key={o.folder} className="p-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-xs font-mono text-muted-foreground">{o.date}</span>
              {o.category && (
                <>
                  <span className="text-xs text-muted-foreground">·</span>
                  <span className="text-xs px-2 py-0.5 rounded border border-accent/40 text-accent">{o.category}</span>
                </>
              )}
              {o.lever && <span className="text-xs text-muted-foreground">{o.lever}</span>}
            </div>
            <p className="text-sm truncate text-foreground/80">{o.concept}</p>
          </div>
          <Button
            size="sm"
            onClick={() => openReel(o)}
            className="bg-pink-600 hover:bg-pink-500 text-white shrink-0"
          >
            <Send size={14} className="mr-2" />
            Publish
          </Button>
        </Card>
      ))}
    </div>
  );
}

// ─── History ─────────────────────────────────────────────────────────────────

function HistoryTab() {
  const [outputs, setOutputs] = useState<ReelOutput[]>([]);
  const [loading, setLoading] = useState(true);
  const [publishingSlug, setPublishingSlug] = useState<string | null>(null);
  const [publishOpen, setPublishOpen] = useState<ReelOutput | null>(null);
  const [publishCaption, setPublishCaption] = useState('');

  const load = () => {
    setLoading(true);
    fetchReelOutputs().then(setOutputs).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const handleDelete = async (o: ReelOutput) => {
    if (!confirm(`Delete ${o.folder}?`)) return;
    await deleteReelOutput(o.date, o.reel_slug);
    toast.success('Deleted');
    load();
  };

  const openPublish = (o: ReelOutput) => {
    const defaultCaption = (o.concept + (o.hashtags ? `\n\n${o.hashtags}` : '')).trim();
    setPublishCaption(defaultCaption);
    setPublishOpen(o);
  };

  const handlePublish = async () => {
    if (!publishOpen) return;
    setPublishingSlug(publishOpen.reel_slug);
    try {
      const res = await publishReelToInstagram(
        publishOpen.date,
        publishOpen.reel_slug,
        publishCaption || undefined,
      );
      toast.success(`Reel published (ID: ${res.post_id})`);
      setPublishOpen(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error publishing');
    } finally {
      setPublishingSlug(null);
    }
  };

  const pickVersion = (scene: ReelOutput['scenes'][number]): SceneVersion | null => {
    if (!scene.versions.length) return null;
    if (scene.favorite_version != null) {
      const fav = scene.versions.find((v) => v.version === scene.favorite_version);
      if (fav) return fav;
    }
    return scene.versions[scene.versions.length - 1];
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground text-sm py-16">
        <Loader2 size={16} className="animate-spin" /> Loading...
      </div>
    );
  }

  if (outputs.length === 0) {
    return (
      <div className="text-center py-20 text-muted-foreground">
        <p className="text-lg mb-2">No generated reels yet</p>
        <p className="text-sm">Generate scenes in the "New" tab.</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {outputs.map((o) => (
        <Card key={o.folder} className="p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <span className="text-xs font-mono text-muted-foreground">{o.date}</span>
                <span className="text-xs text-muted-foreground">·</span>
                {o.category && (
                  <span className="text-xs px-2 py-0.5 rounded border border-accent/40 text-accent">{o.category}</span>
                )}
                {o.lever && <span className="text-xs text-muted-foreground">{o.lever}</span>}
                <span className="text-xs text-muted-foreground">·</span>
                <span className="text-xs text-muted-foreground">{o.scenes.length} scenes</span>
              </div>
              <p className="text-sm text-foreground/80 max-w-xl">{o.concept}</p>
            </div>
            <div className="flex gap-2 flex-wrap justify-end">
              {o.final_url && (
                <Button size="sm" variant="outline" asChild>
                  <a href={o.final_url} download={`${o.reel_slug}.mp4`}>
                    <Download size={14} className="mr-2" /> final.mp4
                  </a>
                </Button>
              )}
              {o.final_url && (
                <Button
                  size="sm"
                  onClick={() => openPublish(o)}
                  disabled={publishingSlug === o.reel_slug}
                  className="bg-pink-600 hover:bg-pink-500 text-white"
                >
                  {publishingSlug === o.reel_slug ? (
                    <><Loader2 size={14} className="animate-spin mr-2" />Publishing…</>
                  ) : (
                    <><Send size={14} className="mr-2" />Publish</>
                  )}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleDelete(o)}
                className="text-red-500 hover:text-red-400"
              >
                <Trash2 size={14} />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {o.scenes.map((s) => {
              const v = pickVersion(s);
              if (!v?.video_url) return null;
              return (
                <video
                  key={s.scene_number}
                  src={v.video_url}
                  controls
                  playsInline
                  className="w-full rounded border border-border bg-black"
                />
              );
            })}
          </div>
        </Card>
      ))}

      {publishOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="bg-background border border-border rounded-xl p-6 w-full max-w-lg space-y-4 shadow-xl">
            <h2 className="text-base font-semibold">Publish Reel to Instagram</h2>
            <p className="text-xs text-muted-foreground font-mono">{publishOpen.reel_slug}</p>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Caption</label>
              <Textarea
                value={publishCaption}
                onChange={(e) => setPublishCaption(e.target.value)}
                rows={5}
                className="text-sm"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" size="sm" onClick={() => setPublishOpen(null)} disabled={!!publishingSlug}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handlePublish}
                disabled={!!publishingSlug}
                className="bg-pink-600 hover:bg-pink-500 text-white"
              >
                {publishingSlug ? (
                  <><Loader2 size={14} className="animate-spin mr-2" />Publishing…</>
                ) : (
                  <><Send size={14} className="mr-2" />Publish now</>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Bulk generate images (all reels of a Director file) ──────────────────────

function BulkGenerateImages({
  filename,
  reels,
  pricing,
  onDone,
}: {
  filename: string;
  reels: ReelBrief[];
  pricing: ReelsPricing | null;
  onDone: () => void;
}) {
  const jobs = useReelJobs();
  const date = dateFromFilename(filename);
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [generatedBySlug, setGeneratedBySlug] = useState<Record<string, Set<number>>>({});
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, errors: 0 });

  const loadGenerated = useCallback(() => {
    fetchReelOutputs().then((all) => {
      const map: Record<string, Set<number>> = {};
      all
        .filter((o) => o.date === date)
        .forEach((o) => {
          map[o.reel_slug] = new Set(
            o.scenes.filter((s) => s.versions.length > 0).map((s) => s.scene_number),
          );
        });
      setGeneratedBySlug(map);
    });
  }, [date]);

  useEffect(() => {
    loadGenerated();
  }, [loadGenerated]);

  // Scenes that need an image: NOT continuation (those extend the previous video),
  // and not already generated.
  const missing = useMemo(() => {
    const list: { reel: ReelBrief; scene: ReelBrief['scenes'][number] }[] = [];
    for (const reel of reels) {
      const gen = generatedBySlug[reel.slug] ?? new Set<number>();
      for (const scene of reel.scenes) {
        if (scene.continuation) continue;
        if (gen.has(scene.number)) continue;
        list.push({ reel, scene });
      }
    }
    return list;
  }, [reels, generatedBySlug]);

  const continuationCount = useMemo(
    () => reels.reduce((n, r) => n + r.scenes.filter((s) => s.continuation).length, 0),
    [reels],
  );

  const cost = missing.length * (pricing?.image_per_scene ?? 0.1);

  const run = async () => {
    if (missing.length === 0) {
      toast.info('No images pending (or all scenes are continuation).');
      return;
    }
    if (
      !confirm(
        `Generate ${missing.length} images across ${reels.length} reels for ~${fmtMoney(cost)}? (continuation scenes are skipped)`,
      )
    )
      return;
    setRunning(true);
    setProgress({ done: 0, total: missing.length, errors: 0 });
    for (const { reel, scene } of missing) {
      const res = await jobs.startGenerateImage({
        filename,
        reel_number: reel.number,
        scene_number: scene.number,
        setting: scene.setting,
        expression: scene.expression,
        aspect_ratio: aspectRatio,
        reel_slug: reel.slug,
      });
      setProgress((p) => ({ ...p, done: p.done + 1, errors: p.errors + (res ? 0 : 1) }));
    }
    setRunning(false);
    loadGenerated();
    onDone();
    toast.success('Images generated.');
  };

  if (reels.length === 0) return null;

  const pct = progress.total ? (progress.done / progress.total) * 100 : 0;

  return (
    <Card className="p-4 space-y-3 border-accent/30">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <span className="text-sm font-medium">Generate all images in the file</span>
          <p className="text-xs text-muted-foreground">
            {missing.length > 0
              ? `${missing.length} images missing across ${reels.length} reels`
              : `No images pending in ${reels.length} reels`}
            {continuationCount > 0
              ? ` · ${continuationCount} continuation scenes skipped (no image needed)`
              : ''}
          </p>
        </div>
        <Button onClick={run} disabled={running || missing.length === 0}>
          {running ? (
            <>
              <Loader2 size={14} className="mr-2 animate-spin" />
              Generating {progress.done}/{progress.total}…
            </>
          ) : (
            <>
              <Sparkles size={14} className="mr-2" />
              Generate missing images — {missing.length} (~{fmtMoney(cost)})
            </>
          )}
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <Label className="text-xs text-muted-foreground">Aspect:</Label>
        <Select value={aspectRatio} onValueChange={setAspectRatio}>
          <SelectTrigger className="h-7 text-xs w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ASPECT_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value} className="text-xs">
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {running && (
        <div className="space-y-1">
          <div className="h-1.5 w-full rounded bg-muted overflow-hidden">
            <div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-[11px] text-muted-foreground">
            {progress.done}/{progress.total} generated
            {progress.errors > 0 ? ` · ${progress.errors} with error` : ''} · don't close this tab
          </p>
        </div>
      )}
    </Card>
  );
}

// ─── Main page ───────────────────────────────────────────────────────────────

export default function Reels() {
  const [tab, setTab] = useState<Tab>('new');
  const [files, setFiles] = useState<{ filename: string; reels_count: number }[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [reels, setReels] = useState<ReelBrief[]>([]);
  const [selectedReel, setSelectedReel] = useState<ReelBrief | null>(null);
  const [pricing, setPricing] = useState<ReelsPricing | null>(null);
  const [loading, setLoading] = useState(false);
  const [generatedMap, setGeneratedMap] = useState<Record<string, number>>({});

  useEffect(() => {
    fetchDirectorFiles().then((fs) => {
      setFiles(fs);
      if (fs.length > 0) setSelectedFile(fs[0].filename);
    });
    fetchReelsPricing().then(setPricing).catch(() => setPricing(null));
  }, []);

  const refreshGeneratedMap = (filename: string | null) => {
    if (!filename) return;
    fetchReelOutputs().then((all) => {
      const date = dateFromFilename(filename);
      const map: Record<string, number> = {};
      all.filter((o) => o.date === date).forEach((o) => {
        map[o.reel_slug] = o.scenes.filter((s) => s.versions.length > 0).length;
      });
      setGeneratedMap(map);
    });
  };

  useEffect(() => {
    if (!selectedFile) {
      setReels([]);
      return;
    }
    setLoading(true);
    fetchDirectorFileReels(selectedFile)
      .then(setReels)
      .catch(() => {
        toast.error('Error loading reels');
        setReels([]);
      })
      .finally(() => setLoading(false));
    setSelectedReel(null);
    refreshGeneratedMap(selectedFile);
  }, [selectedFile]);

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">Reels</h1>
        <p className="text-muted-foreground">
          Turn Director scripts into 9:16 vertical videos with your brand mascot via nano-banana-pro/edit + Veo 3.1 Fast.
        </p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList>
          <TabsTrigger value="new">
            <FileText size={14} className="mr-2" />
            New from Director
          </TabsTrigger>
          <TabsTrigger value="publish">
            <Send size={14} className="mr-2" />
            Publish
          </TabsTrigger>
          <TabsTrigger value="history">
            <Film size={14} className="mr-2" />
            History
          </TabsTrigger>
        </TabsList>

        <TabsContent value="new" className="mt-6">
          {files.length === 0 ? (
            <Card className="p-8 text-center text-muted-foreground">
              <p className="text-lg mb-2">No Director outputs found</p>
              <p className="text-sm">Run Director first to generate reel scripts.</p>
            </Card>
          ) : (
            <div className="space-y-4">
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">Director output</Label>
                <Select value={selectedFile ?? undefined} onValueChange={setSelectedFile}>
                  <SelectTrigger className="max-w-sm">
                    <SelectValue placeholder="Choose a Director file" />
                  </SelectTrigger>
                  <SelectContent>
                    {files.map((f) => (
                      <SelectItem key={f.filename} value={f.filename}>
                        {f.filename} ({f.reels_count} reels)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {loading ? (
                <div className="flex items-center gap-2 text-muted-foreground text-sm py-16">
                  <Loader2 size={16} className="animate-spin" /> Loading reels...
                </div>
              ) : selectedReel ? (
                <ReelEditor
                  filename={selectedFile!}
                  reel={selectedReel}
                  pricing={pricing}
                  onBack={() => {
                    setSelectedReel(null);
                    refreshGeneratedMap(selectedFile);
                  }}
                />
              ) : (
                <div className="space-y-4">
                  <BulkGenerateImages
                    key={selectedFile}
                    filename={selectedFile!}
                    reels={reels}
                    pricing={pricing}
                    onDone={() => refreshGeneratedMap(selectedFile)}
                  />
                  <ReelsList
                    reels={reels}
                    generatedMap={generatedMap}
                    onSelect={setSelectedReel}
                  />
                </div>
              )}
            </div>
          )}
        </TabsContent>

        <TabsContent value="publish" className="mt-6">
          <PublishTab />
        </TabsContent>

        <TabsContent value="history" className="mt-6">
          <HistoryTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

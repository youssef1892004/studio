import React, { useState, useMemo } from 'react';
import { Image, Wand2, Sparkles, Plus, Loader2, CheckCircle2, DollarSign, Layers } from 'lucide-react';
import toast from 'react-hot-toast';
import { resolvePlayableMediaUrl } from '../preview/VideoLayerRenderer';

interface ImageGenerationPanelProps {
  project?: any;
  onAddImage?: (file: { url: string; width?: number; height?: number; type: string }) => void;
  onAssetsUpdated?: (newAssets: any[]) => void;
  onGenerate?: (prompt: string, model: string, aspectRatio: string, count: number) => void;
  onOpenThumbnailStudio?: () => void;
}

interface AspectRatioConfig {
  value: string;
  label: string;
  width: number;
  height: number;
}

const ASPECT_RATIOS: AspectRatioConfig[] = [
  { value: '16:9', label: 'Landscape (16:9)', width: 1344, height: 768 },
  { value: '9:16', label: 'Portrait (9:16)', width: 768, height: 1344 },
  { value: '1:1',  label: 'Square (1:1)',     width: 1024, height: 1024 },
  { value: '4:3',  label: 'Standard (4:3)',   width: 1152, height: 864 },
  { value: '21:9', label: 'Cinematic (21:9)', width: 1536, height: 640 },
];

const STYLES = [
  { id: 'photorealistic', name: 'Photorealistic' },
  { id: 'cinematic',      name: 'Cinematic' },
  { id: '3d_render',      name: '3D Render' },
  { id: 'illustration',   name: 'Illustration' },
  { id: 'minimal',        name: 'Minimalist' },
  { id: 'raw',            name: 'Raw / Direct' },
];

interface GeneratedImageState {
  url: string;
  assetId?: string;
  width: number;
  height: number;
  aspectRatio: string;
  costUsd: number;
  sizeBytes?: number;
  prompt: string;
}

const ImageGenerationPanel: React.FC<ImageGenerationPanelProps> = ({
  project,
  onAddImage,
  onAssetsUpdated,
  onOpenThumbnailStudio,
}) => {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [style, setStyle] = useState('photorealistic');
  const [isGenerating, setIsGenerating] = useState(false);
  const [lastGenerated, setLastGenerated] = useState<GeneratedImageState | null>(null);

  // Selected dimensions and pricing formula: $0.014 * (width / 1024) * (height / 1024)
  const currentPreset = useMemo(() => {
    return ASPECT_RATIOS.find((r) => r.value === aspectRatio) || ASPECT_RATIOS[0];
  }, [aspectRatio]);

  const expectedCost = useMemo(() => {
    const cost = 0.014 * (currentPreset.width / 1024) * (currentPreset.height / 1024);
    return Math.round(cost * 100000) / 100000;
  }, [currentPreset]);

  const inputBase =
    'w-full px-4 py-3 rounded-xl focus:outline-none focus:ring-1 focus:ring-studio-ui-border bg-studio-bg border border-studio-ui-border text-white placeholder-white/30 text-sm';
  const labelBase = 'block text-sm font-semibold text-white mb-2';

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      toast.error('يرجى كتابة وصف الصورة أولاً (Please enter a prompt)');
      return;
    }

    if (!project?.id) {
      toast.error('لم يتم تحديد المشروع الحالي (Project ID missing)');
      return;
    }

    setIsGenerating(true);
    const toastId = toast.loading('جاري توليد الصورة عبر DeepInfra (FLUX.2 Klein 4B)...');

    try {
      const res = await fetch('/api/ai/editing/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          prompt: trimmed,
          aspectRatio,
          style,
          width: currentPreset.width,
          height: currentPreset.height,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to generate image');
      }

      toast.success('تم إنشاء الصورة وحفظها في المشروع بنجاح!', { id: toastId });

      const newImage: GeneratedImageState = {
        url: data.url,
        assetId: data.assetId,
        width: data.width || currentPreset.width,
        height: data.height || currentPreset.height,
        aspectRatio: data.aspectRatio || aspectRatio,
        costUsd: data.costUsd || expectedCost,
        sizeBytes: data.sizeBytes,
        prompt: trimmed,
      };

      setLastGenerated(newImage);

      // Trigger asset updates so the new Wasabi asset appears under Media/Assets
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('project-assets-updated', {
            detail: { projectId: project.id, assetId: data.assetId, url: data.url },
          })
        );
      }
      if (onAssetsUpdated && data.url) {
        onAssetsUpdated([data.url]);
      }
    } catch (err: any) {
      console.error('[ImageGenerationPanel] Error:', err);
      toast.error(err.message || 'فشل توليد الصورة', { id: toastId });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddToTimeline = () => {
    if (!lastGenerated) return;

    if (onAddImage) {
      onAddImage({
        url: lastGenerated.url,
        width: lastGenerated.width,
        height: lastGenerated.height,
        type: 'image',
      });
      toast.success('تمت إضافة الصورة إلى التايملاين!');
    } else {
      toast.error('لا يمكن إضافة الصورة مباشرة إلى التايملاين');
    }
  };

  return (
    <div className="h-full flex flex-col p-6 space-y-6 overflow-y-auto custom-scrollbar bg-studio-panel text-white">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-studio-bg border border-studio-ui-border">
          <Image className="w-6 h-6 text-white" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-white">توليد الصور الذكي</h2>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 font-mono">
              FLUX.2 Klein 4B
            </span>
          </div>
          <p className="text-xs text-white/50">توليد فوري للصور الاحترافية عبر DeepInfra وحفظها في التخزين السحابي</p>
        </div>
      </div>

      {/* AI Thumbnail Studio Quick Access Card */}
      {onOpenThumbnailStudio && (
        <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#00A6FB]/20 via-purple-600/15 to-[#0A1C29] border border-[#00A6FB]/40 flex items-center justify-between gap-3 shadow-lg">
          <div className="space-y-0.5 text-right flex-1">
            <div className="text-xs font-black text-white flex items-center gap-1.5 justify-end">
              <span className="text-[10px] bg-[#00A6FB] text-black px-1.5 py-0.5 rounded font-extrabold">جديد</span>
              <span>استوديو الصور المصغرة لليوتيوب</span>
              <Sparkles className="w-3.5 h-3.5 text-[#00A6FB]" />
            </div>
            <p className="text-[10px] text-gray-300">
              تصميم كامل 16:9 مع خطوط عربية وتأثيرات إضاءة واقتراحات AI
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenThumbnailStudio}
            className="px-3.5 py-2 rounded-lg bg-[#00A6FB] hover:bg-[#0094e0] text-black font-black text-xs shadow-md shrink-0 transition-transform active:scale-95 cursor-pointer"
          >
            فتح الاستوديو
          </button>
        </div>
      )}

      {/* Model & Provider Info */}
      <div className="p-3 rounded-xl bg-studio-bg/60 border border-studio-ui-border/60 text-xs flex items-center justify-between">
        <div className="flex items-center gap-2 text-white/70">
          <Sparkles className="w-4 h-4 text-purple-400" />
          <span>المزود: <strong>DeepInfra</strong></span>
          <span className="text-white/30">•</span>
          <span>النموذج: <strong>FLUX.2 Klein 4B</strong></span>
        </div>
        <div className="flex items-center gap-1 text-emerald-400 font-mono">
          <DollarSign className="w-3.5 h-3.5" />
          <span>التكلفة المتوقعة: ${expectedCost.toFixed(4)}</span>
        </div>
      </div>

      {/* Prompt Input */}
      <div className="space-y-2">
        <label className={labelBase}>وصف الصورة (Prompt)</label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="مثال: A cinematic software developer workspace in neon ambient light, realistic 8k..."
          className={`${inputBase} h-28 resize-none`}
          disabled={isGenerating}
        />
        <div className="flex items-center gap-2 text-xs text-white/45">
          <Wand2 className="w-3.5 h-3.5" />
          <span>كلما كان الوصف دقيقاً ومفصلاً بالإنجليزية، كلما كانت النتيجة أعلى جودة</span>
        </div>
      </div>

      {/* Style Preset */}
      <div className="space-y-2">
        <label className={labelBase}>النمط الفني (Style)</label>
        <div className="grid grid-cols-3 gap-2">
          {STYLES.map((s) => (
            <button
              key={s.id}
              onClick={() => setStyle(s.id)}
              disabled={isGenerating}
              className={[
                'px-3 py-2 rounded-lg text-xs font-medium transition-all border text-center',
                style === s.id
                  ? 'bg-purple-600/30 border-purple-500 text-white'
                  : 'bg-studio-bg border-studio-ui-border text-white/70 hover:border-white/40',
              ].join(' ')}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>

      {/* Aspect Ratio */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className={labelBase}>نسبة الأبعاد (Aspect Ratio)</label>
          <span className="text-xs text-white/50 font-mono">
            {currentPreset.width} × {currentPreset.height} px
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {ASPECT_RATIOS.map((ratio) => (
            <button
              key={ratio.value}
              onClick={() => setAspectRatio(ratio.value)}
              disabled={isGenerating}
              className={[
                'px-3 py-2.5 rounded-xl transition-all font-medium text-xs text-white border flex items-center justify-between',
                aspectRatio === ratio.value
                  ? 'bg-studio-panel border-purple-500 shadow-sm'
                  : 'bg-studio-bg border-studio-ui-border hover:border-white/50',
              ].join(' ')}
            >
              <span>{ratio.label}</span>
              <span className="text-[10px] text-white/40 font-mono">
                ${(0.014 * (ratio.width / 1024) * (ratio.height / 1024)).toFixed(4)}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Latest Generated Image Preview */}
      {lastGenerated && (
        <div className="space-y-3 p-4 rounded-xl bg-studio-bg border border-purple-500/30 animate-in fade-in">
          <div className="flex items-center justify-between text-xs text-white/70">
            <span className="flex items-center gap-1.5 text-emerald-400 font-medium">
              <CheckCircle2 className="w-4 h-4" /> تم التوليد بنجاح
            </span>
            <span className="font-mono text-white/50">
              {lastGenerated.width} × {lastGenerated.height} • ${lastGenerated.costUsd.toFixed(4)}
            </span>
          </div>

          <div
            draggable={true}
            onDragStart={(e) => {
              const payload = JSON.stringify({
                action: "add",
                url: lastGenerated.url,
                name: lastGenerated.prompt.slice(0, 30) || 'AI Generated Image',
                type: 'image',
                width: lastGenerated.width,
                height: lastGenerated.height,
              });
              e.dataTransfer.setData("application/json", payload);
              e.dataTransfer.setData("text/plain", payload);
              e.dataTransfer.effectAllowed = "copy";
            }}
            className="relative rounded-lg overflow-hidden border border-studio-ui-border bg-black/40 aspect-video flex items-center justify-center cursor-grab active:cursor-grabbing hover:border-purple-500/50 transition-colors group select-none"
            title="اسحب وأفلت في التايملاين (Drag & Drop to Timeline)"
          >
            <img
              src={resolvePlayableMediaUrl(lastGenerated.url)}
              alt={lastGenerated.prompt}
              className="max-h-60 w-full object-contain pointer-events-none"
              onError={(e) => {
                const target = e.currentTarget;
                if (!target.src.includes('/api/asset-proxy')) {
                  target.src = `/api/asset-proxy?url=${encodeURIComponent(lastGenerated.url)}`;
                }
              }}
            />
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-xs font-semibold text-white pointer-events-none">
              <span className="bg-black/75 px-3 py-1.5 rounded-full border border-white/20 shadow">
                اسحب إلى التايملاين ✋ (Drag to Timeline)
              </span>
            </div>
          </div>

          <button
            onClick={handleAddToTimeline}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition-colors shadow cursor-pointer active:scale-[0.99]"
          >
            <Plus className="w-4 h-4" />
            إضافة إلى التايملاين (Add to Timeline)
          </button>
        </div>
      )}

      {/* Generate Button */}
      <button
        onClick={handleGenerate}
        disabled={!prompt.trim() || isGenerating}
        className="w-full flex items-center justify-center gap-2 px-6 py-4 font-bold rounded-xl transition-all duration-300 mt-auto text-white bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed shadow-lg"
      >
        {isGenerating ? (
          <>
            <Loader2 className="animate-spin w-5 h-5 text-white" />
            <span>جاري التوليد عبر FLUX.2 Klein 4B...</span>
          </>
        ) : (
          <>
            <Sparkles className="w-5 h-5" />
            <span>توليد الصورة (${expectedCost.toFixed(4)})</span>
          </>
        )}
      </button>
    </div>
  );
};

export default ImageGenerationPanel;

import {
  SlidersHorizontal,
  LayoutGrid,
  Type,
  Mic,
  Music,
  Filter,
  Sparkles,
  FileText,
  Image as ImageIcon,
  Shuffle,
  Wand2,
  LayoutTemplate,
  Layers,
} from "lucide-react";
import { useParams } from "next/navigation";
import type { StudioController } from "../hooks/useStudioController";

interface LeftPanelTitleProps {
  studio: StudioController;
}

/**
 * Icon + title of the contextual left panel, based on the active tool.
 */
export function LeftPanelTitle({ studio }: LeftPanelTitleProps) {
  const { activeLeftTool, selectedItem } = studio;
  const isAr = useParams()?.locale === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  return (
    <h2 className="text-base font-semibold text-foreground flex items-center gap-2 truncate" dir={isAr ? "rtl" : "ltr"}>
      {activeLeftTool === "properties" ? (
        <>
          <SlidersHorizontal className="w-4 h-4 text-[#00B4D8] shrink-0" />
          <span className="truncate">
            {t("الخصائص", "Properties")} —{" "}
            {selectedItem
              ? `${selectedItem.type}: ${(selectedItem as any).name || selectedItem.id.slice(0, 8)}`
              : t("اللوحة", "Canvas")}
          </span>
        </>
      ) : activeLeftTool === "motion" ? (
        <>
          <LayoutTemplate className="w-4 h-4 text-[#00B4D8] shrink-0" />
          <span>{t("موشن جرافيك", "Motion Graphics")}</span>
        </>
      ) : activeLeftTool === "transitions" ? (
        <>
          <Shuffle className="w-4 h-4 text-[#00B4D8] shrink-0" />
          <span>{t("الانتقالات البصرية", "Transitions")}</span>
        </>
      ) : activeLeftTool === "image" ? (
        <>
          <ImageIcon className="w-4 h-4 text-[#00B4D8] shrink-0" />
          <span>{t("توليد الصور بالذكاء الاصطناعي", "AI Image Generator")}</span>
        </>
      ) : activeLeftTool === "media" || activeLeftTool === "library" || activeLeftTool === "uploads" || activeLeftTool === "assets" || activeLeftTool === "templates" ? (
        <>
          <LayoutGrid className="w-4 h-4 text-[#00B4D8] shrink-0" />
          <span>{t("الوسائط ومكتبة الستوك", "Media & Stock")}</span>
        </>
      ) : activeLeftTool === "text" ? (
        <>
          <Type className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{t("النصوص والعناوين", "Text & Titles")}</span>
        </>
      ) : activeLeftTool === "voice" || activeLeftTool === "ai_voice" || activeLeftTool === "add" ? (
        <>
          <Mic className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{t("التعليق الصوتي (TTS)", "Voiceover (TTS)")}</span>
        </>
      ) : activeLeftTool === "audio" ? (
        <>
          <Music className="w-4 h-4 text-sky-400 shrink-0" />
          <span>{t("الموسيقى والمؤثرات الصوتية", "Music & SFX")}</span>
        </>
      ) : activeLeftTool === "filter" ? (
        <>
          <Filter className="w-4 h-4 text-pink-400 shrink-0" />
          <span>{t("الفلاتر والمؤثرات البصرية", "Visual FX & Filters")}</span>
        </>
      ) : activeLeftTool === "transcript" ? (
        <>
          <FileText className="w-4 h-4 text-[#00B4D8] shrink-0" />
          <span>{t("التفريغ الصوتي والترجمة (STT)", "Transcript & Captions (STT)")}</span>
        </>
      ) : activeLeftTool === "ai_audit" ? (
        <>
          <Sparkles className="w-4 h-4 text-[#00A6FB] shrink-0" />
          <span>{t("المراجع الذكي", "AI Audit")}</span>
        </>
      ) : activeLeftTool === "layers" ? (
        <>
          <Layers className="w-4 h-4 text-[#00B4D8] shrink-0" />
          <span>{t("إدارة الطبقات والمسارات", "Layers & Tracks")}</span>
        </>
      ) : activeLeftTool === "ai_director" || activeLeftTool === "scenes" ? (
        <>
          <Wand2 className="w-4 h-4 text-[#00B4D8] shrink-0" />
          <span>{t("مخرج الفيديو الذكي (AI Director)", "AI Video Director")}</span>
        </>
      ) : (
        <span>{t("الاستوديو", "Studio")}</span>
      )}
    </h2>
  );
}

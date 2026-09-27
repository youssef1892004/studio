interface SubToolTab {
  id: string;
  label: string;
}

interface SubToolTabsProps {
  tabs: SubToolTab[];
  activeId: string;
  onSelect: (id: string) => void;
}

/** Pill-style tab strip shown above the panel for tools that have sub-tools (Add, Library). */
export function SubToolTabs({ tabs, activeId, onSelect }: SubToolTabsProps) {
  return (
    <div className="flex p-2 gap-2 border-b border-border bg-muted/20 shrink-0">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onSelect(t.id)}
          className={`flex-1 text-xs py-1.5 rounded-md transition-colors font-medium ${activeId === t.id ? "bg-primary text-white shadow-sm" : "hover:bg-muted text-muted-foreground"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Editor | Studio"
};

export default function StudioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div 
        dir="ltr"
        lang="en"
        style={{ 
          direction: 'ltr',
          unicodeBidi: 'isolate',
          textAlign: 'left' 
        }}
        className="w-full min-h-screen bg-background text-foreground overflow-hidden"
    >
      {children}
    </div>
  );
}

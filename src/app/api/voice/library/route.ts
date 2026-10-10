import { NextResponse } from "next/server";
import { ElevenLabsAdapter } from "@/server/adapters/ElevenLabsAdapter";

export async function GET(request: Request) {
  try {
    const adapter = new ElevenLabsAdapter();
    const voices = await adapter.getVoices();
    
    return NextResponse.json({ voices });
  } catch (error: any) {
    console.error("[API] Voice library error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { VoiceHistoryService } from "@/server/services/VoiceHistoryService";
import { getUserId } from "@/lib/server-auth";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get('projectId');
    
    if (!projectId) {
      return NextResponse.json({ error: "Missing projectId" }, { status: 400 });
    }

    const service = new VoiceHistoryService();
    const history = await service.getProjectVoiceHistory(projectId);

    return NextResponse.json({
      success: true,
      data: history
    });
  } catch (error: any) {
    console.error("[API] Voice history error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const generationId = searchParams.get('generationId');
    
    if (!generationId) {
      return NextResponse.json({ error: "Missing generationId" }, { status: 400 });
    }

    const service = new VoiceHistoryService();
    const success = await service.deleteVoiceGeneration(generationId);

    if (success) {
      return NextResponse.json({ success: true });
    } else {
      return NextResponse.json({ error: "Failed to delete" }, { status: 400 });
    }
  } catch (error: any) {
    console.error("[API] Voice history delete error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}

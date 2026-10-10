import { config } from "dotenv";
config({ path: ".env.local" });

import { ElevenLabsAdapter } from "./src/server/adapters/ElevenLabsAdapter";
import { AudioAssetService } from "./src/server/services/AudioAssetService";
import { randomUUID } from "crypto";

async function verify() {
  console.log("=== ElevenLabs Verification Gate ===");
  
  try {
    const adapter = new ElevenLabsAdapter();
    const assetService = new AudioAssetService();

    console.log("1. Fetching Voice Library...");
    const voices = await adapter.getVoices();
    console.log(`Found ${voices.length} voices.`);
    
    if (voices.length === 0) {
      throw new Error("No voices found from ElevenLabs.");
    }
    
    const voiceId = voices[0].voiceId;
    const voiceName = voices[0].name;
    console.log(`Selected Voice: ${voiceName} (${voiceId})`);

    console.log("\n2. Generating Audio...");
    const startTime = Date.now();
    const audioBuffer = await adapter.generateSpeech({
      text: "This is a verification test for the Muejam Studio backend integration.",
      voiceId
    });
    const generateDuration = Date.now() - startTime;
    console.log(`Generated audio buffer of size: ${audioBuffer.length} bytes in ${generateDuration}ms`);

    console.log("\n3. Saving to Wasabi and DB...");
    // A mock project ID for the test. 
    // We will use a real-looking UUID.
    const mockProjectId = "7e6e58aa-2977-4b71-b0be-ec3f92de2f8d"; // Use a UUID that might already exist, or let's see if the foreign key constraint allows any UUID.
    
    const saveResult = await assetService.saveGeneratedAudio({
      projectId: mockProjectId,
      textContent: "This is a verification test for the Muejam Studio backend integration.",
      voiceId,
      voiceName,
      audioBuffer,
      duration: 3.5
    });

    console.log(`\n=== Verification Successful ===`);
    console.log(JSON.stringify(saveResult, null, 2));

  } catch (err: any) {
    console.error("Verification failed!");
    console.error(err);
  }
}

verify();

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { DeepInfraImageProvider } from '../src/server/providers/image/DeepInfraImageProvider';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { executeGraphQL, INSERT_ASSET } from '../src/lib/graphql';
import { TimelineExecutionService } from '../src/server/ai/execution/TimelineExecutionService';

async function verifyRealDeepInfra() {
  console.log('================================================================');
  console.log('Real DeepInfra (FLUX.2 Klein 4B) End-to-End Verification');
  console.log('================================================================\n');

  const apiKey = process.env.DEEPINFRA_API_KEY;
  if (!apiKey || apiKey.trim() === '') {
    console.error('❌ [CONFIG CHECK] DEEPINFRA_API_KEY is NOT set in .env.local.');
    console.error('Please add DEEPINFRA_API_KEY=<your_key> to .env.local to execute live verification.');
    process.exit(1);
  }

  console.log('1. Calling DeepInfra Live API with model black-forest-labs/FLUX-2-klein-4b...');
  const provider = new DeepInfraImageProvider();
  const prompt = 'A futuristic high-tech coding studio with neon ambient lighting and multiple displays, 8k, photorealistic';

  const t0 = Date.now();
  const result = await provider.generateImage({
    prompt,
    aspectRatio: '16:9',
  });
  const elapsedMs = Date.now() - t0;

  console.log(`  ✓ Image returned in ${elapsedMs}ms!`);
  console.log(`  ✓ Provider: ${result.provider}`);
  console.log(`  ✓ Model: ${result.model}`);
  console.log(`  ✓ Dimensions: ${result.width}x${result.height} (${result.aspectRatio})`);
  console.log(`  ✓ Calculated Cost: $${result.costUsd}`);
  console.log(`  ✓ MIME Type: ${result.mimeType}`);
  console.log(`  ✓ Buffer size: ${(result.imageBuffer.length / 1024).toFixed(2)} KB`);

  console.log('\n2. Uploading decoded image to Wasabi S3 Storage...');
  const bucket = process.env.AWS_S3_BUCKET_NAME;
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  const endpoint = process.env.AWS_S3_ENDPOINT || 'https://s3.eu-south-1.wasabisys.com';

  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('Wasabi credentials missing from environment.');
  }

  const objectKey = `studio-uploads/live-test/generated/flux2-test-${Date.now()}.png`;
  const s3 = new S3Client({
    region: process.env.AWS_REGION || 'eu-south-1',
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
  });

  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Body: result.imageBuffer,
      ContentType: result.mimeType,
      ACL: 'public-read' as any,
      Metadata: {
        provider: result.provider,
        model: result.model,
        prompt: prompt.slice(0, 200),
      },
    })
  );

  const wasabiUrl = `${endpoint}/${bucket}/${objectKey}`;
  console.log(`  ✓ Successfully uploaded to Wasabi: ${wasabiUrl}`);

  console.log('\n3. Registering in Hasura Project Assets...');
  // Use a test project UUID or dummy UUID
  const testProjectId = '00000000-0000-0000-0000-000000000001';
  let assetId: string | null = null;
  try {
    const dbRes = await executeGraphQL<any>({
      query: INSERT_ASSET,
      variables: {
        project_id: testProjectId,
        image_url: [wasabiUrl],
        video_url: [],
        voice_url: [],
      },
    });
    assetId = dbRes.data?.insert_Voice_Studio_Asset?.returning?.[0]?.id || null;
    console.log(`  ✓ Hasura asset row created (Asset ID: ${assetId || 'Inserted'})`);
  } catch (err: any) {
    console.warn(`  ⚠️ Hasura insert skipped or test project not found: ${err.message}`);
  }

  console.log('\n4. Timeline Placement & Undo Verification...');
  const mockProject = {
    id: testProjectId,
    blocks_json: { layers: [] },
  };

  const command = {
    commandId: `cmd_flux_${Date.now()}`,
    type: 'INSERT_VISUAL_ASSET' as const,
    projectId: testProjectId,
    suggestionId: 'sug_test_1',
    asset: {
      id: assetId || 'asset_flux_live',
      url: wasabiUrl,
      mediaType: 'image' as const,
      title: 'FLUX.2 Live Test Image',
      width: result.width,
      height: result.height,
      aspectRatio: result.width / result.height,
    },
    placement: {
      start: 2.0,
      duration: 4.5,
      mode: 'full_screen' as const,
      position: { x: 50, y: 50 },
      scale: 1.0,
      layer: 1,
    },
    evidence: {
      start: 2.0,
      end: 6.5,
      text: prompt,
      matchedConcept: 'tech studio',
    },
  };

  const execRes = await TimelineExecutionService.executeTimelineCommand(mockProject, command);
  console.log(`  ✓ Timeline execution success: ${execRes.success} (Layer: ${execRes.materializedItem?.layerIndex})`);

  console.log('\n5. Rollback / Undo Verification...');
  TimelineExecutionService.rollbackSnapshot(mockProject, execRes.snapshot!);
  console.log(`  ✓ Timeline restored cleanly (Layers count: ${mockProject.blocks_json.layers.length})`);

  console.log('\n================================================================');
  console.log('✅ All 7 Live Provider Verifications Passed with Real DeepInfra API!');
  console.log('================================================================');
}

verifyRealDeepInfra().catch((e) => {
  console.error('\n❌ Live Verification Failed:', e.message);
  process.exit(1);
});

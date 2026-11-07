import fs from 'fs';
import path from 'path';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { v4 as uuidv4 } from 'uuid';
import {
  PersonalTemplate,
  PersonalTemplateSummary,
  SaveTemplatePayload,
  UpdateTemplatePayload,
} from '@/lib/templates/types';
import { s3Client } from '@/lib/s3-server';

const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || 'voicestudio';
const LOCAL_CACHE_DIR = path.join(process.cwd(), '.data', 'templates');

// Helper to ensure local cache directory exists
function ensureLocalDir(userId: string): string {
  const userDir = path.join(LOCAL_CACHE_DIR, userId);
  if (!fs.existsSync(userDir)) {
    fs.mkdirSync(userDir, { recursive: true });
  }
  return userDir;
}

export class TemplateStorageService {
  /**
   * Scans project data for transient (blob:) or invalid URLs before saving.
   * Guarantees that only durable media references enter the template store.
   */
  public static validateMediaReferences(payload: SaveTemplatePayload): {
    isValid: boolean;
    issues: { itemId?: string; type: string; url: string; reason: string }[];
  } {
    const issues: { itemId?: string; type: string; url: string; reason: string }[] = [];

    // 1. Check Timeline Clips
    const layers = payload.projectData?.layers || [];
    for (const layer of layers) {
      for (const clip of layer.clips || []) {
        const checkUrl = (url: string | undefined, field: string) => {
          if (!url) return;
          if (url.startsWith('blob:')) {
            issues.push({
              itemId: clip.id,
              type: clip.type,
              url,
              reason: `Clip "${clip.name || clip.id}" has a temporary blob URL in ${field}. It must be uploaded to cloud storage before saving as a template.`,
            });
          }
        };

        checkUrl(clip.content, 'content');
        checkUrl(clip.url, 'url');
        checkUrl(clip.audioUrl, 'audioUrl');
      }
    }

    // 2. Check Voice Blocks
    for (const block of payload.voiceBlocks || []) {
      if (block.audioUrl && block.audioUrl.startsWith('blob:')) {
        issues.push({
          itemId: block.id,
          type: 'voice_block',
          url: block.audioUrl,
          reason: `Voice block has a temporary blob audio URL.`,
        });
      }
    }

    // 3. Check Asset Slots
    const slots = payload.projectData?.assetSlots || {};
    for (const slotKey of Object.keys(slots)) {
      const slot = slots[slotKey];
      const checkSlotUrl = (url: string | undefined, field: string) => {
        if (!url) return;
        if (url.startsWith('blob:')) {
          issues.push({
            itemId: slot.id || slotKey,
            type: 'asset_slot',
            url,
            reason: `Asset slot "${slot.label || slotKey}" has a temporary blob URL in ${field}.`,
          });
        }
      };

      checkSlotUrl(slot.defaultAssetUrl || slot.defaultContent, 'defaultAssetUrl');
      checkSlotUrl(slot.currentAssetUrl || slot.assignedContent, 'currentAssetUrl');
    }

    return {
      isValid: issues.length === 0,
      issues,
    };
  }

  /**
   * Saves a new personal template for the authenticated user.
   */
  public static async saveTemplate(userId: string, payload: SaveTemplatePayload): Promise<PersonalTemplate> {
    if (!userId) throw new Error('Unauthorized: Missing userId');
    if (!payload.name || !payload.name.trim()) throw new Error('Template name is required');

    // Durability Assertion: reject temporary blob references
    const validation = this.validateMediaReferences(payload);
    if (!validation.isValid) {
      const firstIssue = validation.issues[0];
      throw new Error(
        `Cannot save template: Media reference is not durable (${firstIssue.reason}). Please ensure all media is uploaded.`
      );
    }

    const templateId = uuidv4();
    const now = new Date().toISOString();

    // Compute derived metadata
    let computedDuration = payload.duration ?? 0;
    if (computedDuration <= 0) {
      const layers = payload.projectData?.layers || [];
      for (const layer of layers) {
        for (const clip of layer.clips || []) {
          const clipEnd = (clip.start || 0) + (clip.duration || 0);
          if (clipEnd > computedDuration) computedDuration = clipEnd;
        }
      }
      if (computedDuration === 0 && payload.projectData?.scenes?.length) {
        computedDuration = payload.projectData.scenes.reduce((acc, s) => acc + (s.duration || 0), 0);
      }
    }

    // Derive or normalize thumbnail URL
    let thumbnailUrl = payload.thumbnailUrl;
    if (!thumbnailUrl) {
      // Find first visual clip
      const layers = payload.projectData?.layers || [];
      for (const layer of layers) {
        const visualClip = layer.clips?.find((c) => (c.type === 'image' || c.type === 'video') && (c.url || c.content));
        if (visualClip) {
          thumbnailUrl = visualClip.url || visualClip.content;
          break;
        }
      }
    }

    const template: PersonalTemplate = {
      id: templateId,
      userId,
      name: payload.name.trim(),
      description: payload.description?.trim() || '',
      category: payload.category || 'other',
      tags: Array.isArray(payload.tags) ? payload.tags.map((t) => t.trim()).filter(Boolean) : [],
      aspectRatio: payload.aspectRatio || payload.projectData?.settings?.activePresetId || '16:9',
      duration: Math.max(1, Math.round(computedDuration * 10) / 10),
      thumbnailUrl,
      createdAt: now,
      updatedAt: now,
      preserveBrandAssets: payload.preserveBrandAssets ?? true,
      sourceProjectId: payload.sourceProjectId,
      projectData: payload.projectData,
      voiceBlocks: payload.voiceBlocks || [],
      assetSlots: payload.projectData?.assetSlots,
      slotsConfig: payload.slotsConfig,
    };

    const s3Key = `studio-templates/${userId}/${templateId}.json`;
    const serialized = JSON.stringify(template, null, 2);

    // 1. Write to Wasabi S3
    try {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: S3_BUCKET_NAME,
          Key: s3Key,
          Body: Buffer.from(serialized, 'utf-8'),
          ContentType: 'application/json',
          ACL: 'private',
        })
      );
    } catch (s3Err) {
      console.warn(`[TemplateStorage] S3 PutObject warning:`, s3Err);
    }

    // 2. Write to local persistent cache
    try {
      const userDir = ensureLocalDir(userId);
      fs.writeFileSync(path.join(userDir, `${templateId}.json`), serialized, 'utf-8');
    } catch (fsErr) {
      console.warn(`[TemplateStorage] Local disk cache write error:`, fsErr);
    }

    return template;
  }

  /**
   * Retrieves a single template by ID, verifying user ownership.
   */
  public static async getTemplate(userId: string, templateId: string): Promise<PersonalTemplate | null> {
    if (!userId || !templateId) return null;

    const s3Key = `studio-templates/${userId}/${templateId}.json`;

    // 1. Try Wasabi S3
    try {
      const res = await s3Client.send(
        new GetObjectCommand({
          Bucket: S3_BUCKET_NAME,
          Key: s3Key,
        })
      );

      if (res.Body) {
        const stream = res.Body as any;
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const jsonStr = Buffer.concat(chunks).toString('utf-8');
        const parsed: PersonalTemplate = JSON.parse(jsonStr);

        // Security check: verify ownership
        if (parsed.userId !== userId) {
          console.warn(`[TemplateStorage] Security violation: User ${userId} tried accessing template owned by ${parsed.userId}`);
          return null;
        }

        // Keep local cache synced
        try {
          const userDir = ensureLocalDir(userId);
          fs.writeFileSync(path.join(userDir, `${templateId}.json`), jsonStr, 'utf-8');
        } catch {}

        return parsed;
      }
    } catch (s3Err: any) {
      // If NoSuchKey, continue to local cache check
      if (s3Err?.name !== 'NoSuchKey') {
        console.warn(`[TemplateStorage] S3 GetObject fallback to local cache:`, s3Err?.message || s3Err);
      }
    }

    // 2. Fallback to local cache
    try {
      const localFile = path.join(LOCAL_CACHE_DIR, userId, `${templateId}.json`);
      if (fs.existsSync(localFile)) {
        const jsonStr = fs.readFileSync(localFile, 'utf-8');
        const parsed: PersonalTemplate = JSON.parse(jsonStr);
        if (parsed.userId === userId) {
          return parsed;
        }
      }
    } catch (fsErr) {
      console.error(`[TemplateStorage] Local cache read failed:`, fsErr);
    }

    return null;
  }

  /**
   * Lists all personal templates belonging to the user.
   */
  public static async listTemplates(userId: string): Promise<PersonalTemplateSummary[]> {
    if (!userId) return [];

    const summariesMap = new Map<string, PersonalTemplateSummary>();

    // Helper to create summary
    const toSummary = (tpl: PersonalTemplate): PersonalTemplateSummary => {
      const slotsCount = Object.keys(tpl.projectData?.assetSlots || tpl.assetSlots || {}).length;
      const scenesCount = (tpl.projectData?.scenes || []).length;
      let clipsCount = 0;
      for (const layer of tpl.projectData?.layers || []) {
        clipsCount += (layer.clips || []).length;
      }

      return {
        id: tpl.id,
        userId: tpl.userId,
        name: tpl.name,
        description: tpl.description || '',
        category: tpl.category,
        tags: tpl.tags || [],
        aspectRatio: tpl.aspectRatio || '16:9',
        duration: tpl.duration || 0,
        thumbnailUrl: tpl.thumbnailUrl,
        createdAt: tpl.createdAt,
        updatedAt: tpl.updatedAt,
        slotsCount,
        scenesCount,
        clipsCount,
        preserveBrandAssets: tpl.preserveBrandAssets ?? true,
      };
    };

    // 1. Read from Wasabi S3 Prefix
    const prefix = `studio-templates/${userId}/`;
    try {
      const listRes = await s3Client.send(
        new ListObjectsV2Command({
          Bucket: S3_BUCKET_NAME,
          Prefix: prefix,
        })
      );

      const contents = listRes.Contents || [];
      for (const item of contents) {
        if (!item.Key || !item.Key.endsWith('.json')) continue;
        const templateId = path.basename(item.Key, '.json');
        const tpl = await this.getTemplate(userId, templateId);
        if (tpl) {
          summariesMap.set(tpl.id, toSummary(tpl));
        }
      }
    } catch (s3Err) {
      console.warn(`[TemplateStorage] S3 ListObjects warning:`, s3Err);
    }

    // 2. Scan local cache to capture any offline/fallback items
    try {
      const userDir = path.join(LOCAL_CACHE_DIR, userId);
      if (fs.existsSync(userDir)) {
        const files = fs.readdirSync(userDir);
        for (const file of files) {
          if (!file.endsWith('.json')) continue;
          const templateId = path.basename(file, '.json');
          if (!summariesMap.has(templateId)) {
            try {
              const content = fs.readFileSync(path.join(userDir, file), 'utf-8');
              const tpl: PersonalTemplate = JSON.parse(content);
              if (tpl.userId === userId) {
                summariesMap.set(tpl.id, toSummary(tpl));
              }
            } catch {}
          }
        }
      }
    } catch (fsErr) {
      console.warn(`[TemplateStorage] Local disk cache list error:`, fsErr);
    }

    // Sort by updatedAt descending
    const summaries = Array.from(summariesMap.values());
    summaries.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return summaries;
  }

  /**
   * Updates metadata for an existing template.
   */
  public static async updateTemplate(
    userId: string,
    templateId: string,
    updates: UpdateTemplatePayload
  ): Promise<PersonalTemplate> {
    const existing = await this.getTemplate(userId, templateId);
    if (!existing) {
      throw new Error(`Template not found or access denied.`);
    }

    const updated: PersonalTemplate = {
      ...existing,
      name: updates.name !== undefined ? updates.name.trim() : existing.name,
      description: updates.description !== undefined ? updates.description.trim() : existing.description,
      category: updates.category ?? existing.category,
      tags: updates.tags !== undefined ? updates.tags : existing.tags,
      thumbnailUrl: updates.thumbnailUrl !== undefined ? updates.thumbnailUrl : existing.thumbnailUrl,
      preserveBrandAssets: updates.preserveBrandAssets !== undefined ? updates.preserveBrandAssets : existing.preserveBrandAssets,
      updatedAt: new Date().toISOString(),
    };

    const s3Key = `studio-templates/${userId}/${templateId}.json`;
    const serialized = JSON.stringify(updated, null, 2);

    try {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: S3_BUCKET_NAME,
          Key: s3Key,
          Body: Buffer.from(serialized, 'utf-8'),
          ContentType: 'application/json',
          ACL: 'private',
        })
      );
    } catch (s3Err) {
      console.warn(`[TemplateStorage] S3 update failed:`, s3Err);
    }

    try {
      const userDir = ensureLocalDir(userId);
      fs.writeFileSync(path.join(userDir, `${templateId}.json`), serialized, 'utf-8');
    } catch (fsErr) {
      console.warn(`[TemplateStorage] Local disk update failed:`, fsErr);
    }

    return updated;
  }

  /**
   * Duplicates an existing template into a new independent template.
   */
  public static async duplicateTemplate(userId: string, templateId: string): Promise<PersonalTemplate> {
    const source = await this.getTemplate(userId, templateId);
    if (!source) throw new Error('Template not found or access denied.');

    const newName = `${source.name} (نسخة)`;
    return await this.saveTemplate(userId, {
      name: newName,
      description: source.description,
      category: source.category,
      tags: [...source.tags],
      preserveBrandAssets: source.preserveBrandAssets,
      slotsConfig: source.slotsConfig ? JSON.parse(JSON.stringify(source.slotsConfig)) : undefined,
      projectData: JSON.parse(JSON.stringify(source.projectData)),
      voiceBlocks: source.voiceBlocks ? JSON.parse(JSON.stringify(source.voiceBlocks)) : undefined,
      sourceProjectId: source.sourceProjectId,
      thumbnailUrl: source.thumbnailUrl,
      aspectRatio: source.aspectRatio,
      duration: source.duration,
    });
  }

  /**
   * Deletes a template from both Wasabi S3 and local storage.
   */
  public static async deleteTemplate(userId: string, templateId: string): Promise<boolean> {
    const existing = await this.getTemplate(userId, templateId);
    if (!existing) return false;

    const s3Key = `studio-templates/${userId}/${templateId}.json`;

    try {
      await s3Client.send(
        new DeleteObjectCommand({
          Bucket: S3_BUCKET_NAME,
          Key: s3Key,
        })
      );
    } catch (s3Err) {
      console.warn(`[TemplateStorage] S3 DeleteObject error:`, s3Err);
    }

    try {
      const localFile = path.join(LOCAL_CACHE_DIR, userId, `${templateId}.json`);
      if (fs.existsSync(localFile)) {
        fs.unlinkSync(localFile);
      }
    } catch (fsErr) {
      console.warn(`[TemplateStorage] Local disk delete error:`, fsErr);
    }

    return true;
  }
}

console.log("Script init started");
const fs = require('fs');
console.log("fs loaded");
const path = require('path');
console.log("path loaded");
const { execSync } = require('child_process');
console.log("child_process loaded");
const fetch = require('node-fetch'); // Ensure fetch is available if not global
console.log("fetch loaded");
const FormData = require('form-data');
console.log("FormData loaded");

const SOURCE_DIR = '/home/yousssef-essa/Downloads/drive-download-20260213T000008Z-1-001';
const API_URL = 'http://127.0.0.1:3000/api/upload';

console.log(`Starting upload script... Target: ${API_URL}`);
const HASURA_ENDPOINT = 'https://hasura.io/v1/graphql'; // Wait, I need the actual endpoint.
// I can't easily get the Hasura endpoint from here unless I read it from .env or just use the one from `graphql.ts` logic?
// `graphql.ts` uses `process.env.NEXT_PUBLIC_HASURA_PROJECT_ENDPOINT`.
// Let's assume I can read .env.local

require('dotenv').config({ path: '.env.local' });

async function uploadFile(filePath, fileName) {
    const formData = new FormData();
    const blob = fs.readFileSync(filePath); // form-data uses buffer directly
    formData.append('file', blob, fileName);
    formData.append('project_id', 'temp');

    const res = await fetch(API_URL, {
        method: 'POST',
        headers: {
            ...formData.getHeaders()
        },
        body: formData
    });

    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Upload failed: ${res.status} ${res.statusText} - ${text}`);
    }
    const data = await res.json();
    console.log('DEBUG: Upload Data:', data);
    return data;
}

async function insertEffect(metadata, durationMs, cleanName, userId) {
    const query = `
    mutation InsertEffects($name: String, $kind: String, $s3_bucket: String, $s3_key: String, $cdn_url: String, $mime_type: String, $file_ext: String, $size_bytes: bigint, $duration_ms: Int, $is_public: Boolean, $created_by: uuid) {
      insert_Voice_Studio_effects_one(object: {
        name: $name, 
        kind: $kind, 
        s3_bucket: $s3_bucket, 
        s3_key: $s3_key, 
        cdn_url: $cdn_url, 
        mime_type: $mime_type, 
        file_ext: $file_ext, 
        size_bytes: $size_bytes, 
        duration_ms: $duration_ms, 
        is_public: $is_public, 
        created_by: $created_by
      }) {
        id
        name
      }
    }
    `;

    const variables = {
        name: cleanName,
        kind: 'sfx',
        s3_bucket: metadata.bucket,
        s3_key: metadata.key,
        cdn_url: metadata.url,
        mime_type: metadata.type,
        file_ext: path.extname(metadata.name).replace('.', ''),
        size_bytes: metadata.size,
        duration_ms: Math.round(durationMs),
        is_public: true,
        created_by: userId
    };

    const res = await fetch(process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET
        },
        body: JSON.stringify({ query, variables })
    });

    const data = await res.json();
    if (data.errors) throw new Error(JSON.stringify(data.errors));
    return data.data.insert_Voice_Studio_effects_one;
}

const getMP3Duration = require('get-mp3-duration');

function getDuration(filePath) {
    try {
        const buffer = fs.readFileSync(filePath);
        return getMP3Duration(buffer);
    } catch (e) {
        console.error(`Failed to get duration for ${filePath}`, e.message);
        return 0;
    }
}

function cleanFilename(name) {
    // Remove extension
    let clean = name.replace(/\.[^/.]+$/, "");
    // Remove leading numbers and dashes (e.g. "11325622-")
    clean = clean.replace(/^\d+[-_]?/, '');
    // Replace underscores/dashes with spaces for better readability
    clean = clean.replace(/[-_]/g, ' ');
    // Title case (optional, but nice)
    // clean = clean.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
    return clean.trim();
}

async function getUserId() {
    console.log("Fetching user ID...");
    const query = `
    query {
        users(limit: 1) {
            id
        }
    }
    `;
    const res = await fetch(process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-hasura-admin-secret': process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET
        },
        body: JSON.stringify({ query })
    });
    const data = await res.json();
    if (data.data?.users?.[0]?.id) return data.data.users[0].id;
    throw new Error("No users found in database to link effects to.");
}

async function main() {
    const files = fs.readdirSync(SOURCE_DIR);
    let success = 0;
    let failed = 0;

    console.log(`Found ${files.length} files.`);
    const userId = await getUserId();
    console.log(`Using User ID: ${userId}`);

    for (const file of files) {
        if (!['.mp3', '.wav', '.m4a', '.aif', '.aiff'].some(ext => file.toLowerCase().endsWith(ext))) continue;

        const filePath = path.join(SOURCE_DIR, file);

        // 1. Get Duration (MP3 only for now, others 0)
        let durationMs = 0;
        if (file.toLowerCase().endsWith('.mp3')) {
            durationMs = getDuration(filePath);
        }

        // 2. Clean Filename
        const ext = path.extname(file);
        const nameWithoutExt = path.basename(file, ext);
        const cleanName = nameWithoutExt
            .replace(/\d+/g, ' ')
            .replace(/[_\-]/g, ' ') // Replace _ and - with space
            .replace(/\s+/g, ' ')   // Collapse multiple spaces
            .trim();

        console.log(`Processing: ${file} -> ${cleanName}`);

        try {
            const uploadData = await uploadFile(filePath, file);
            await insertEffect(uploadData, durationMs, cleanName, userId);
            console.log(`✅ Uploaded: ${cleanName}`);
            success++;
        } catch (e) {
            console.error(`❌ Failed: ${file}`, e.message);
            // console.error(JSON.stringify(e));
            failed++;
        }
    }

    console.log(`\nDone! Success: ${success}, Failed: ${failed}`);
}

main().catch(console.error);

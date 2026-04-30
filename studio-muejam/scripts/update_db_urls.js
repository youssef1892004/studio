
const fetch = require('node-fetch');
require('dotenv').config({ path: '.env.local' });

const HASURA_GRAPHQL_URL = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET;

async function getEffects() {
    const query = `
    query {
        Voice_Studio_effects(limit: 1000, order_by: {created_at: desc}) {
            id
            s3_key
            cdn_url
            name
        }
    }
    `;
    const res = await fetch(HASURA_GRAPHQL_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-hasura-admin-secret': HASURA_ADMIN_SECRET
        },
        body: JSON.stringify({ query })
    });
    const data = await res.json();
    if (data.errors) throw new Error(JSON.stringify(data.errors));
    return data.data.Voice_Studio_effects || [];
}

async function updateEffectUrl(id, newUrl) {
    const query = `
    mutation UpdateEffect($id: uuid!, $url: String!) {
        update_Voice_Studio_effects_by_pk(pk_columns: {id: $id}, _set: {cdn_url: $url}) {
            id
        }
    }
    `;
    const variables = { id, url: newUrl };

    try {
        const res = await fetch(HASURA_GRAPHQL_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-hasura-admin-secret': HASURA_ADMIN_SECRET
            },
            body: JSON.stringify({ query, variables })
        });
        const data = await res.json();
        if (data.errors) throw new Error(JSON.stringify(data.errors));
        return true;
    } catch (e) {
        console.error(`Failed to update ${id}:`, e.message);
        return false;
    }
}

async function main() {
    console.log('Fetching all effects to check...');
    const effects = await getEffects();
    console.log(`Found ${effects.length} effects.`);

    let success = 0;
    for (const effect of effects) {
        if (effect.s3_key && (!effect.cdn_url || !effect.cdn_url.startsWith('/api/audio'))) {
            const newUrl = `/api/audio?key=${encodeURIComponent(effect.s3_key)}`;
            await updateEffectUrl(effect.id, newUrl);
            console.log(`✅ Updated: ${effect.name} -> ${newUrl}`);
            success++;
        }
    }
    console.log(`\nDone! Updated ${success} remaining effects.`);
}

main().catch(console.error);


// const fetch = require('node-fetch'); // Native fetch in Node 18+
require('dotenv').config({ path: '.env.local' });

async function main() {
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
    console.log(JSON.stringify(data, null, 2));
}

main().catch(console.error);

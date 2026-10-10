import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

const url = "https://genai.ghaymah.systems/v1/chat/completions";
const key = process.env.GHAYMAH_GENAI_API_KEY || '';

async function test(authHeader: string, name: string) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": authHeader
      },
      body: JSON.stringify({
        model: "DeepSeek-V3-0324",
        messages: [{ role: "user", content: "Hi" }]
      })
    });
    const text = await res.text();
    console.log(`[${name}] Status: ${res.status}. Body: ${text.slice(0, 100)}`);
  } catch (err) {
    console.log(`[${name}] Fetch error:`, err);
  }
}

async function run() {
  console.log("Raw Key:", key);
  await test(key, "Just key");
  await test(`Bearer ${key}`, "Bearer + key");
  await test(`Bearer Bearer ${key}`, "Double Bearer");
}

run();

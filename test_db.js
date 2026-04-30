import { executeGraphQL, GET_ASSETS } from './src/lib/graphql';

async function checkProject() {
    try {
        const data = await executeGraphQL({
            query: `
        query test {
          Voice_Studio_Project(where: {id: {_eq: "93376fc1-c8ae-4103-8923-9f495ff41d7d"}}) {
            id
            blocks_json
          }
        }
      `
        });
        console.log("Project blocks_json:", JSON.stringify(data?.data?.Voice_Studio_Project[0]?.blocks_json).slice(0, 1500));
    } catch (e) { console.error(e); }
}

checkProject();

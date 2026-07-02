const query = `{
  __type(name: "Voice_Studio_voice_generations") {
    fields {
      name
    }
  }
}`;

fetch('http://localhost:8080/v1/graphql', {
  method: 'POST',
  headers: {
    'x-hasura-admin-secret': 'myadminsecretkey',
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ query })
}).then(r => r.json()).then(data => console.log(JSON.stringify(data, null, 2)));

const url = "https://kimi-0b05f102fff9.hosted.ghaymah.systems/ai/status/uploads/4f0ef3ea-5019-43cc-aa5c-af6a4280898e.mp4?debug=transcript";
fetch(url)
  .then(res => res.text())
  .then(text => console.log(text))
  .catch(console.error);

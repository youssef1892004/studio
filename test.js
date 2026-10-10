const obj = {
  get message() {
    return this._e.message.startsWith('x');
  }
};
try {
  JSON.stringify(obj);
} catch (e) {
  console.log(e.stack);
}

// node:path for the screen tests' drive: only what src/node/jobFolders.js uses.
const join = (...bits) => bits.join('/').replace(/\/+/g, '/');
const extname = (n) => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i) : ''; };
export default { join, extname };

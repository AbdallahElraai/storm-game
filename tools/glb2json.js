// Converts .glb models to glTF JSON with the binary buffer inlined (for hosts that will not serve .glb).
// Usage: node tools/glb2json.js path/to/*.glb   (replaces each .glb with a .json; the game loads either)
const fs = require('fs');
for (const f of process.argv.slice(2)) {
  const b = fs.readFileSync(f);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error('not glb ' + f);
  let off = 12, json = null, bin = null;
  while (off < b.length) { const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4); const data = b.subarray(off + 8, off + 8 + len); if (type === 0x4E4F534A) json = JSON.parse(data.toString('utf8')); else if (type === 0x004E4942) bin = data; off += 8 + len; }
  if (bin && json.buffers && json.buffers[0] && !json.buffers[0].uri) json.buffers[0].uri = 'data:application/octet-stream;base64,' + bin.toString('base64');
  fs.writeFileSync(f.replace(/\.glb$/, '.json'), JSON.stringify(json)); fs.unlinkSync(f);
}

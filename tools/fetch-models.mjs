// Downloads the tokenizer and config files the tests compare against, at pinned revisions,
// and checks each file's SHA-256. They are not kept in the repository because they belong to
// their model authors. Usage: node tools/fetch-models.mjs [target dir, default tests/models]
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { fileURLToPath } from 'url';
const root = path.resolve(process.argv[2] || fileURLToPath(new URL('../tests/models', import.meta.url)));
const MODELS = {
  'Llama-3.2-1B-Instruct': ['unsloth/Llama-3.2-1B-Instruct', '5a8abab4a5d6f164389b1079fb721cfab8d7126c', {
    'config.json': 'dfb67fd8afe73a1c75245824ef9d64a6ba8983025447e3bf76aa1ea57ee46152',
    'tokenizer.json': '6b9e4e7fb171f92fd137b777cc2714bf87d11576700a1dcd7a399e7bbe39537b',
    'tokenizer_config.json': '9ddd255c19fe319c8d4e891163540382e9fbda99f394674f2a929efc47d57458' }],
  'Qwen2.5-0.5B-Instruct': ['Qwen/Qwen2.5-0.5B-Instruct', '7ae557604adf67be50417f59c2c2f167def9a775', {
    'config.json': '18e18afcaccafade98daf13a54092927904649e1dd4eba8299ab717d5d94ff45',
    'tokenizer.json': 'c0382117ea329cdf097041132f6d735924b697924d6f6fc3945713e96ce87539',
    'tokenizer_config.json': '5b5d4f65d0acd3b2d56a35b56d374a36cbc1c8fa5cf3b3febbbfabf22f359583' }],
  'Qwen3-0.6B': ['Qwen/Qwen3-0.6B', 'c1899de289a04d12100db370d81485cdf75e47ca', {
    'config.json': '660db3b73d788119c04535e48cf9be5f55bc3100841a718637ae695b442f27dd',
    'tokenizer.json': 'aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4',
    'tokenizer_config.json': 'd5d09f07b48c3086c508b30d1c9114bd1189145b74e982a265350c923acd8101' }],
  'SmolLM2-135M-Instruct': ['HuggingFaceTB/SmolLM2-135M-Instruct', '12fd25f77366fa6b3b4b768ec3050bf629380bac', {
    'config.json': '8eb740e8bbe4cff95ea7b4588d17a2432deb16e8075bc5828ff7ba9be94d982a',
    'tokenizer.json': '9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c',
    'tokenizer_config.json': '4ec77d44f62efeb38d7e044a1db318f6a939438425312dfa333b8382dbad98df' }],
};
const sha = b => crypto.createHash('sha256').update(b).digest('hex'); let bad = 0;
for (const [dir, [repo, rev, files]] of Object.entries(MODELS)) {
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  for (const [f, want] of Object.entries(files)) {
    const out = path.join(root, dir, f);
    if (fs.existsSync(out) && sha(fs.readFileSync(out)) === want) { console.log('have', dir + '/' + f); continue; }
    const r = await fetch(`https://huggingface.co/${repo}/resolve/${rev}/${f}`);
    if (!r.ok) { console.log('FAIL', dir + '/' + f, r.status); bad++; continue; }
    const b = Buffer.from(await r.arrayBuffer()), got = sha(b);
    if (got !== want) { console.log('FAIL', dir + '/' + f, 'sha256', got); bad++; continue; }
    fs.writeFileSync(out, b); console.log('got ', dir + '/' + f, b.length, 'bytes');
  }
}
process.exit(bad ? 1 : 0);

// 打安装包（installer/）：先编不带东西的卸载程序，再把要装的文件压成 payload.br，带着它编安装程序。
//
//   node scripts/setup.mjs <leafstarter.exe> <输出的 setup.exe> [--version 0.1.5] [--debug]
//
// release.mjs 里调用 buildSetup；单独跑是为了调安装界面。--debug 编调试版（开发者工具可用、LS_SETUP_TEST=1 时用测试用的名字）
// payload.br 的格式：brotli( [头的长度 u32 LE][头 JSON { version, files: [{ name, size }] }][各文件内容依次排] )
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brotliCompressSync, constants as Z } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {{ exe: string, out: string, version: string, build: string, debug?: boolean, sign?: (file: string) => void }} o
 * @returns {string} 安装程序的路径
 */
export function buildSetup({ exe, out, version, build, debug = false, sign = () => {} }) {
    const target = join(build, 'setup-target');
    const stage = join(build, 'setup-stage');
    mkdirSync(stage, { recursive: true });
    const profile = debug ? 'debug' : 'release';
    const cargo = (env) => execFileSync('cargo', ['build', ...(debug ? [] : ['--release']), '--manifest-path', join(root, 'installer', 'Cargo.toml')], { stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: target, LS_VERSION: version, ...env } });
    const built = join(target, profile, 'leafstarter-setup.exe');

    // ① 卸载程序：同一个程序，不带安装包
    console.log('编卸载程序…');
    cargo({ LS_PAYLOAD: '' });
    const uninstall = join(stage, 'uninstall.exe');
    copyFileSync(built, uninstall);
    sign(uninstall);

    // ② 要装的文件压在一起
    const files = [['leafstarter.exe', exe], ['uninstall.exe', uninstall]];
    for (const f of ['LICENSE', 'NOTICE', 'THIRD-PARTY-LICENSES.txt']) if (existsSync(join(root, f))) files.push([f, join(root, f)]);
    const bufs = files.map(([, p]) => readFileSync(p));
    const header = Buffer.from(JSON.stringify({ version, files: files.map(([name], i) => ({ name, size: bufs[i].length })) }));
    const len = Buffer.alloc(4);
    len.writeUInt32LE(header.length);
    const raw = Buffer.concat([len, header, ...bufs]);
    console.log(`压缩 ${(raw.length / 1048576).toFixed(1)} MB…`);
    const packed = brotliCompressSync(raw, { params: { [Z.BROTLI_PARAM_QUALITY]: debug ? 5 : 11, [Z.BROTLI_PARAM_LGWIN]: 24, [Z.BROTLI_PARAM_SIZE_HINT]: raw.length } });
    const payload = join(stage, 'payload.br');
    writeFileSync(payload, packed);
    console.log(`压好了：${(packed.length / 1048576).toFixed(2)} MB`);

    // ③ 安装程序：带着安装包编
    console.log('编安装程序…');
    cargo({ LS_PAYLOAD: payload });
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(built, out);
    sign(out);
    console.log(`安装程序：${out}（${(statSync(out).size / 1048576).toFixed(2)} MB）`);
    return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = process.argv.slice(2);
    const opt = (n, d) => {
        const i = args.indexOf('--' + n);
        return i >= 0 ? args[i + 1] : d;
    };
    const [exe, out] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1] === '--version'));
    if (!exe || !out) {
        console.error('用法：node scripts/setup.mjs <leafstarter.exe> <输出的 setup.exe> [--version x.y.z] [--debug]');
        process.exit(1);
    }
    const version = opt('version', JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version);
    buildSetup({ exe: resolve(exe), out: resolve(out), version, build: resolve(process.env.LS_BUILD_DIR || join(root, '..', '..', 'LeafStarter-build')), debug: args.includes('--debug') });
}

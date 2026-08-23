#!/usr/bin/env python3
r"""导出浏览器扩展 chrome.storage.local 数据为 JSON，并备份 LevelDB 文件。

用法:
    python export2json.py [扩展ID] [--browser edge|chrome] [--profile Default] [-o 输出文件.json]

    扩展ID 缺省时使用默认值 eaimannnfglpdokjffikjpcdeljbjhfi。

存储位置:
    Edge  : C:\Users\<user>\AppData\Local\Microsoft\Edge\User Data\<profile>\Local Extension Settings\<id>
    Chrome: C:\Users\<user>\AppData\Local\Google\Chrome\User Data\<profile>\Local Extension Settings\<id>

说明:
    数据以 LevelDB 格式存储，包含写前日志 (*.log) 与静态表 (*.ldb)。
    本脚本按 sequence number 合并两者（新的覆盖旧的，删除标记生效），
    仅导出键以 github_star_note_ 开头的记录，并把 JSON 编码的值还原为字符串。
    同时会把目标目录下的 *.log 与 *.ldb 复制到当前运行目录的 backup_<扩展ID> 文件夹作为备份。
"""

import argparse
import glob
import json
import os
import shutil
import struct
import sys
import zlib

DEFAULT_EXTENSION_ID = "eaimannnfglpdokjffikjpcdeljbjhfi"

LOG_BLOCK_SIZE = 32768


def read_varint(buf, pos):
    result = 0
    shift = 0
    while True:
        b = buf[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            break
        shift += 7
    return result, pos


def parse_wal(path):
    """解析 LevelDB 写前日志 (.log)，返回 [(seq, user_key, value_or_None)]。"""
    data = open(path, "rb").read()
    entries = []
    pending = b""
    for block_start in range(0, len(data), LOG_BLOCK_SIZE):
        block_end = min(block_start + LOG_BLOCK_SIZE, len(data))
        rpos = block_start
        while rpos + 7 <= block_end:
            _, length, rtype = struct.unpack_from("<IHB", data, rpos)
            payload_end = rpos + 7 + length
            if payload_end > block_end:
                break
            payload = data[rpos + 7:payload_end]
            if rtype == 1:
                batch = payload
            elif rtype == 2:
                pending = payload
                rpos = payload_end
                continue
            elif rtype == 3:
                pending += payload
                rpos = payload_end
                continue
            elif rtype == 4:
                batch = pending + payload
                pending = b""
            else:
                break
            rpos = payload_end
            if len(batch) < 12:
                continue
            seq = struct.unpack_from("<Q", batch, 0)[0]
            count = struct.unpack_from("<I", batch, 8)[0]
            p = 12
            for _ in range(count):
                etype = batch[p]; p += 1
                klen, p = read_varint(batch, p)
                key = batch[p:p + klen]; p += klen
                ukey = key  # WAL 中键即完整用户键，无内部 tag
                if etype == 1:
                    vlen, p = read_varint(batch, p)
                    value = batch[p:p + vlen]; p += vlen
                    entries.append((seq, ukey, value))
                else:
                    entries.append((seq, ukey, None))
    return entries


def parse_block(block):
    if len(block) < 5:
        return []
    num_restarts = struct.unpack_from("<I", block, len(block) - 4)[0]
    end = len(block) - 4 - num_restarts * 4
    entries = []
    p = 0
    key = b""
    while p < end:
        shared, p = read_varint(block, p)
        non_shared, p = read_varint(block, p)
        value_len, p = read_varint(block, p)
        if p + shared + non_shared > end:
            break
        key = key[:shared] + block[p:p + non_shared]
        p += non_shared
        value = block[p:p + value_len]
        p += value_len
        entries.append((key, value))
    return entries


def parse_sstable(path):
    """解析 LevelDB 静态表 (.ldb/.sst)，返回 [(seq, user_key, value_or_None)]。"""
    data = open(path, "rb").read()
    if len(data) < 48:
        return []
    footer = data[-48:]
    magic = struct.unpack("<Q", footer[40:48])[0]
    if magic != 0xDB4775248B80FB57:
        return []

    def read_handle(buf, pos):
        off, pos = read_varint(buf, pos)
        size, pos = read_varint(buf, pos)
        return off, size, pos

    p = 0
    _, _, p = read_handle(footer, p)  # meta index handle
    idx_off, idx_size, _ = read_handle(footer, p)  # index handle
    idx_entries = parse_block(data[idx_off:idx_off + idx_size])

    result = []
    for _, idx_val in idx_entries:
        off, size, _ = read_handle(idx_val, 0)
        blk = data[off:off + size]
        for k, v in parse_block(blk):
            if len(k) < 8:
                continue
            ukey = k[:-8]  # 去掉内部 8 字节 tag
            # 内部 tag = (seq << 8) | type，小端存储；type 0=删除 1=值
            tag = int.from_bytes(k[-8:], "little")
            etype = tag & 0xFF
            seq = tag >> 8
            if etype == 0:
                result.append((seq, ukey, None))
            else:
                result.append((seq, ukey, v))
    return result


def collect(entries, prefix):
    """按 seq 排序后合并（新覆盖旧，None 表示删除）。"""
    state = {}
    for seq, ukey, value in sorted(entries, key=lambda e: e[0]):
        try:
            u = ukey.decode("utf-8")
        except UnicodeDecodeError:
            continue
        if not u.startswith(prefix):
            continue
        if value is None:
            state.pop(u, None)
        else:
            state[u] = value
    return state


def find_storage_dir(extension_id, browser, profile):
    if os.name != "nt":
        base = os.path.expanduser("~")
        roots = {
            "edge": [os.path.join(base, ".config", "microsoft-edge")],
            "chrome": [os.path.join(base, ".config", "google-chrome")],
        }
    else:
        base = os.environ.get("LOCALAPPDATA", "")
        roots = {
            "edge": [os.path.join(base, "Microsoft", "Edge")],
            "chrome": [os.path.join(base, "Google", "Chrome")],
        }
    for root in roots.get(browser, []):
        candidate = os.path.join(root, "User Data", profile, "Local Extension Settings", extension_id)
        if os.path.isdir(candidate):
            return candidate
    # 兜底：在当前目录下查找（开发时直接 cd 到该目录运行）
    if os.path.isdir(extension_id):
        return extension_id
    return None


def backup_leveldb_files(storage_dir, extension_id):
    """把目标目录下的 *.log 与 *.ldb 复制到当前运行目录的 backup_<扩展ID> 下。"""
    backup_dir = os.path.join(os.getcwd(), f"backup_{extension_id}")
    os.makedirs(backup_dir, exist_ok=True)
    copied = 0
    for pattern in ("*.log", "*.ldb"):
        for f in sorted(glob.glob(os.path.join(storage_dir, pattern))):
            dst = os.path.join(backup_dir, os.path.basename(f))
            shutil.copy2(f, dst)
            copied += 1
    return backup_dir, copied


def main():
    ap = argparse.ArgumentParser(description="导出扩展 chrome.storage.local 数据")
    ap.add_argument("extension_id", nargs="?", default=DEFAULT_EXTENSION_ID,
                    help=f"扩展 ID（默认 {DEFAULT_EXTENSION_ID}）")
    ap.add_argument("--browser", choices=["edge", "chrome"], default="edge")
    ap.add_argument("--profile", default="Default")
    ap.add_argument("-o", "--output", default="data.json", help="输出 JSON 文件路径（默认 data.json）")
    ap.add_argument("--no-backup", action="store_true", help="不复制 LevelDB 文件备份")
    args = ap.parse_args()

    storage_dir = find_storage_dir(args.extension_id, args.browser, args.profile)
    if not storage_dir:
        print(f"未找到扩展 {args.extension_id} 的存储目录（{args.browser}/{args.profile}）", file=sys.stderr)
        sys.exit(1)

    entries = []
    wal_files = sorted(glob.glob(os.path.join(storage_dir, "*.log")))
    sst_files = sorted(glob.glob(os.path.join(storage_dir, "*.ldb")))
    if not wal_files and not sst_files:
        print(f"目录 {storage_dir} 中没有 *.log / *.ldb 文件", file=sys.stderr)
        sys.exit(1)

    if not args.no_backup:
        backup_dir, copied = backup_leveldb_files(storage_dir, args.extension_id)
        print(f"已备份 {copied} 个 LevelDB 文件到 {backup_dir}")

    for f in wal_files:
        entries.extend(parse_wal(f))
    for f in sst_files:
        entries.extend(parse_sstable(f))

    prefix = "github_star_note_"
    state = collect(entries, prefix)

    # chrome.storage 值以 JSON 编码存储，还原为普通字符串/对象
    result = {}
    for k, raw in state.items():
        try:
            result[k] = json.loads(raw.decode("utf-8", errors="replace"))
        except (ValueError, UnicodeDecodeError):
            result[k] = raw.decode("utf-8", errors="replace")

    # 去掉键前缀，输出为 {仓库: 备注}，便于阅读
    plain = {k[len(prefix):]: v for k, v in result.items()}

    output = {"storage_dir": storage_dir, "count": len(plain), "notes": plain}

    if args.output:
        with open(args.output, "w", encoding="utf-8") as fh:
            json.dump(output, fh, ensure_ascii=False, indent=2)
        print(f"已导出 {len(plain)} 条到 {args.output}")
    else:
        print(json.dumps(output, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
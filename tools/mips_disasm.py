#!/usr/bin/env python3
"""Minimal MIPS R3000A disassembler for inspecting SLUS_008.68 routines."""

from __future__ import annotations

import struct
import sys
from pathlib import Path

REGS = [
    "zr", "at", "v0", "v1", "a0", "a1", "a2", "a3",
    "t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7",
    "s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7",
    "t8", "t9", "k0", "k1", "gp", "sp", "fp", "ra",
]


def s16(x: int) -> int:
    return x - 0x10000 if x & 0x8000 else x


def disasm_word(pc: int, w: int) -> str:
    if w == 0:
        return "nop"
    op = (w >> 26) & 0x3F
    rs = (w >> 21) & 0x1F
    rt = (w >> 16) & 0x1F
    rd = (w >> 11) & 0x1F
    sa = (w >> 6) & 0x1F
    fn = w & 0x3F
    imm = w & 0xFFFF
    simm = s16(imm)
    target = ((pc + 4) & 0xF0000000) | ((w & 0x3FFFFFF) << 2)
    btarget = pc + 4 + (simm << 2)

    if op == 0:
        spec = {
            0x00: f"sll {REGS[rd]}, {REGS[rt]}, {sa}",
            0x02: f"srl {REGS[rd]}, {REGS[rt]}, {sa}",
            0x03: f"sra {REGS[rd]}, {REGS[rt]}, {sa}",
            0x04: f"sllv {REGS[rd]}, {REGS[rt]}, {REGS[rs]}",
            0x06: f"srlv {REGS[rd]}, {REGS[rt]}, {REGS[rs]}",
            0x07: f"srav {REGS[rd]}, {REGS[rt]}, {REGS[rs]}",
            0x08: f"jr {REGS[rs]}",
            0x09: f"jalr {REGS[rd]}, {REGS[rs]}",
            0x10: f"mfhi {REGS[rd]}",
            0x12: f"mflo {REGS[rd]}",
            0x18: f"mult {REGS[rs]}, {REGS[rt]}",
            0x19: f"multu {REGS[rs]}, {REGS[rt]}",
            0x1A: f"div {REGS[rs]}, {REGS[rt]}",
            0x1B: f"divu {REGS[rs]}, {REGS[rt]}",
            0x20: f"add {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x21: f"addu {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x22: f"sub {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x23: f"subu {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x24: f"and {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x25: f"or {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x26: f"xor {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x27: f"nor {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x2A: f"slt {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
            0x2B: f"sltu {REGS[rd]}, {REGS[rs]}, {REGS[rt]}",
        }
        return spec.get(fn, f"spec_0x{fn:02x} {w:08x}")

    ops = {
        0x01: lambda: f"{'bgez' if rt == 1 else 'bltz' if rt == 0 else f'regimm_{rt}'} {REGS[rs]}, 0x{btarget:08X}",
        0x02: lambda: f"j 0x{target:08X}",
        0x03: lambda: f"jal 0x{target:08X}",
        0x04: lambda: f"beq {REGS[rs]}, {REGS[rt]}, 0x{btarget:08X}",
        0x05: lambda: f"bne {REGS[rs]}, {REGS[rt]}, 0x{btarget:08X}",
        0x06: lambda: f"blez {REGS[rs]}, 0x{btarget:08X}",
        0x07: lambda: f"bgtz {REGS[rs]}, 0x{btarget:08X}",
        0x08: lambda: f"addi {REGS[rt]}, {REGS[rs]}, {simm}",
        0x09: lambda: f"addiu {REGS[rt]}, {REGS[rs]}, {simm} (0x{imm:x})",
        0x0A: lambda: f"slti {REGS[rt]}, {REGS[rs]}, {simm}",
        0x0B: lambda: f"sltiu {REGS[rt]}, {REGS[rs]}, {simm}",
        0x0C: lambda: f"andi {REGS[rt]}, {REGS[rs]}, 0x{imm:x}",
        0x0D: lambda: f"ori {REGS[rt]}, {REGS[rs]}, 0x{imm:x}",
        0x0E: lambda: f"xori {REGS[rt]}, {REGS[rs]}, 0x{imm:x}",
        0x0F: lambda: f"lui {REGS[rt]}, 0x{imm:x}",
        0x20: lambda: f"lb {REGS[rt]}, {simm}({REGS[rs]})",
        0x21: lambda: f"lh {REGS[rt]}, {simm}({REGS[rs]})",
        0x22: lambda: f"lwl {REGS[rt]}, {simm}({REGS[rs]})",
        0x23: lambda: f"lw {REGS[rt]}, {simm}({REGS[rs]})",
        0x24: lambda: f"lbu {REGS[rt]}, {simm}({REGS[rs]})",
        0x25: lambda: f"lhu {REGS[rt]}, {simm}({REGS[rs]})",
        0x26: lambda: f"lwr {REGS[rt]}, {simm}({REGS[rs]})",
        0x28: lambda: f"sb {REGS[rt]}, {simm}({REGS[rs]})",
        0x29: lambda: f"sh {REGS[rt]}, {simm}({REGS[rs]})",
        0x2A: lambda: f"swl {REGS[rt]}, {simm}({REGS[rs]})",
        0x2B: lambda: f"sw {REGS[rt]}, {simm}({REGS[rs]})",
        0x2E: lambda: f"swr {REGS[rt]}, {simm}({REGS[rs]})",
    }
    if op in ops:
        return ops[op]()
    return f"op_0x{op:02x} {w:08x}"


def disasm_range(code: bytes, base: int, start_addr: int, count: int) -> None:
    off = start_addr - base
    for i in range(count):
        addr = start_addr + i * 4
        if off + i * 4 + 4 > len(code):
            break
        w = struct.unpack_from("<I", code, off + i * 4)[0]
        print(f"  {addr:08X}: {w:08X}  {disasm_word(addr, w)}")


def main() -> None:
    exe = (Path(__file__).resolve().parents[1] / 'extracted' / 'SLUS_008.68').read_bytes()
    code = exe[0x800:]
    base = 0x80010000
    if len(sys.argv) >= 3:
        start = int(sys.argv[1], 16)
        count = int(sys.argv[2])
        disasm_range(code, base, start, count)
    else:
        for addr in (0x8001F590, 0x800213E0, 0x800215A0, 0x8002FCE0):
            print(f"\n=== Disasm @ 0x{addr:08X} ===")
            disasm_range(code, base, addr, 45)


if __name__ == "__main__":
    main()

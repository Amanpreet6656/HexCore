import { assemble } from './assembler.js';
import { CPU } from './cpu.js';
import { KEY_ADDR, STACK_START, VRAM_SIZE, VRAM_START } from './isa.js';
import { PRESETS } from './presets.js';

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

function assertEqual(actual, expected, label) {
    if (actual !== expected) {
        throw new Error(`${label}: expected ${expected}, got ${actual}`);
    }
}

function runProgram(source, maxCycles = 5000) {
    const { bytes } = assemble(source);
    const cpu = new CPU();
    cpu.loadProgram(bytes);
    cpu.run(maxCycles);
    return cpu;
}

export function runSelfTests() {
    const tests = [
        ['LOAD, MOV, NOP, HALT', () => {
            const cpu = runProgram(`
                NOP
                LOAD A, 0x1234
                MOV B, A
                HALT
            `);
            assertEqual(cpu.regs[0], 0x1234, 'A');
            assertEqual(cpu.regs[1], 0x1234, 'B');
            assert(cpu.halted && !cpu.error, 'CPU should halt cleanly');
            assertEqual(cpu.cycles, 4, 'cycles');
        }],

        ['ADD (imm & reg) and wraparound flags', () => {
            const cpu = runProgram(`
                LOAD A, 0xFFFF
                ADD A, 1
                LOAD B, 10
                LOAD C, 32
                ADD B, C
                HALT
            `);
            assertEqual(cpu.regs[0], 0, 'A wrapped to 0');
            assertEqual(cpu.regs[1], 42, 'B = 10 + 32');
            assert(!cpu.flags.Z && !cpu.flags.C, 'flags cleared after normal ADD');

            const cpu2 = runProgram(`
                LOAD A, 0xFFFF
                ADD A, 1
                HALT
            `);
            assert(cpu2.flags.Z && cpu2.flags.C, 'Z and C should be set on 16-bit overflow to 0');
        }],

        ['SUB (imm & reg) and borrow flag', () => {
            const cpu = runProgram(`
                LOAD A, 10
                SUB A, 15
                LOAD B, 50
                LOAD C, 20
                SUB B, C
                HALT
            `);
            assertEqual(cpu.regs[0], 0xfffb, 'A underflow wrap');
            assertEqual(cpu.regs[1], 30, 'B = 50 - 20');

            const cpu2 = runProgram(`
                LOAD A, 5
                SUB A, 6
                HALT
            `);
            assert(cpu2.flags.C && !cpu2.flags.Z, 'C flag set on borrow');
        }],

        ['CMP (imm & reg) preserves registers', () => {
            const cpu = runProgram(`
                LOAD A, 25
                LOAD B, 25
                CMP A, B
                HALT
            `);
            assertEqual(cpu.regs[0], 25, 'A unchanged');
            assert(cpu.flags.Z && !cpu.flags.C, 'Z=1, C=0 when equal');

            const cpu2 = runProgram(`
                LOAD A, 3
                CMP A, 5
                HALT
            `);
            assertEqual(cpu2.regs[0], 3, 'A unchanged');
            assert(!cpu2.flags.Z && cpu2.flags.C, 'Z=0, C=1 when A < 5');
        }],

        ['AND, SHL, SHR bitwise ops', () => {
            const cpu = runProgram(`
                LOAD A, 0x00FF
                AND A, 0x000F
                LOAD B, 1
                SHL B, 5
                LOAD C, 64
                SHR C, 2
                LOAD D, 0xABCD
                SHL D, 16
                HALT
            `);
            assertEqual(cpu.regs[0], 0x000f, 'AND');
            assertEqual(cpu.regs[1], 32, 'SHL');
            assertEqual(cpu.regs[2], 16, 'SHR');
            assertEqual(cpu.regs[3], 0, 'SHL >= 16 yields 0');
            assert(cpu.flags.Z && !cpu.flags.C, 'Z=1, C=0 after zero shift');
        }],

        ['RAND produces byte 0..255', () => {
            const cpu = runProgram(`
                RAND A
                RAND B
                HALT
            `);
            assert(cpu.regs[0] >= 0 && cpu.regs[0] <= 255, 'A in 0..255');
            assert(cpu.regs[1] >= 0 && cpu.regs[1] <= 255, 'B in 0..255');
        }],

        ['LOADM and STOREM access RAM, VRAM, and KEY_ADDR', () => {
            const { bytes } = assemble(`
                LOAD A, 0x0C00
                LOAD B, 12
                STOREM [A], B
                LOAD C, 0x0BFF
                LOADM D, [C]
                HALT
            `);
            const cpu = new CPU();
            cpu.loadProgram(bytes);
            cpu.memory[KEY_ADDR] = 4;
            cpu.run(100);
            assertEqual(cpu.memory[VRAM_START], 12, 'VRAM[0] written');
            assertEqual(cpu.regs[3], 4, 'KEY_ADDR read into D');
        }],

        ['JMP, JZ, JNZ, JC branching & labels', () => {
            const cpu = runProgram(`
                LOAD A, 0
                LOAD B, 5
            loop:
                ADD A, 2
                SUB B, 1
                JNZ loop
                CMP A, 10
                JZ ok
                LOAD C, 0xDEAD
                HALT
            ok:
                LOAD C, 0xCAFE
                CMP B, 1
                JC carried
                LOAD D, 0
                HALT
            carried:
                LOAD D, 1
                HALT
            `);
            assertEqual(cpu.regs[0], 10, 'loop sum');
            assertEqual(cpu.regs[2], 0xcafe, 'JZ taken');
            assertEqual(cpu.regs[3], 1, 'JC taken');
        }],

        ['PUSH and POP stack LIFO order', () => {
            const cpu = runProgram(`
                LOAD A, 0x1111
                LOAD B, 0x2222
                PUSH A
                PUSH B
                POP C
                POP D
                HALT
            `);
            assertEqual(cpu.regs[2], 0x2222, 'C popped B');
            assertEqual(cpu.regs[3], 0x1111, 'D popped A');
            assertEqual(cpu.sp, STACK_START, 'SP restored');
        }],

        ['CALL and RET nested subroutines', () => {
            const cpu = runProgram(`
                LOAD A, 1
                CALL add_two
                HALT
            add_two:
                ADD A, 1
                CALL add_one
                RET
            add_one:
                ADD A, 1
                RET
            `);
            assertEqual(cpu.regs[0], 3, 'nested CALL result');
            assertEqual(cpu.sp, STACK_START, 'SP restored after nested RET');
        }],

        ['Assembler literals, comments, inline labels, case insensitivity', () => {
            const cpu = runProgram(`
                start: load a, 0b1010 ; binary 10
                add a, 0x05           ; hex 5
                add a, 7              ; decimal 7
                halt
            `);
            assertEqual(cpu.regs[0], 22, '10 + 5 + 7');
        }],

        ['Assembler reports line-numbered syntax errors', () => {
            const badCases = [
                ['Undefined label', 'JMP missing_label', /Line 1.*Undefined/i],
                ['Duplicate label', 'lbl:\nNOP\nlbl:\nHALT', /Line 3.*Duplicate/i],
                ['Invalid register', 'LOAD Z, 1', /Line 1.*register/i],
                ['Missing brackets', 'LOADM A, B', /Line 1.*bracketed/i],
                ['Unknown mnemonic', 'FOOBAR A, 1', /Line 1.*Unknown/i],
            ];
            for (const [label, src, pattern] of badCases) {
                let threw = false;
                try {
                    assemble(src);
                } catch (err) {
                    threw = true;
                    assert(pattern.test(err.message), `${label}: unexpected error "${err.message}"`);
                }
                assert(threw, `${label}: expected assembler to throw`);
            }
        }],

        ['Unknown opcode halts CPU with error', () => {
            const cpu = new CPU();
            cpu.loadProgram(new Uint8Array([0xee]));
            const cont = cpu.step();
            assert(!cont && cpu.halted && Boolean(cpu.error), 'unknown opcode should halt with error');
        }],

        ['Program size limit enforced', () => {
            const cpu = new CPU();
            let threw = false;
            try {
                cpu.loadProgram(new Uint8Array(0x0b01));
            } catch {
                threw = true;
            }
            assert(threw, 'program > 2816 bytes should throw');
        }],

        ['All built-in presets assemble within RAM limits', () => {
            const names = Object.keys(PRESETS);
            assert(names.length >= 4, 'expected 4 presets');
            for (const name of names) {
                const res = assemble(PRESETS[name]);
                assert(res.bytes.length > 0 && res.bytes.length <= 0x0b00, `preset ${name} invalid size ${res.bytes.length}`);
            }
        }],

        ['Gradient preset fills all 1024 VRAM pixels accurately', () => {
            const cpu = runProgram(PRESETS.gradient, 50000);
            assert(cpu.halted && !cpu.error, 'gradient should halt cleanly');
            for (let y = 0; y < 32; y++) {
                for (let x = 0; x < 32; x++) {
                    const expected = ((x + y) >> 1) & 15;
                    const actual = cpu.memory[VRAM_START + y * 32 + x];
                    if (actual !== expected) {
                        throw new Error(`pixel (${x},${y}): expected ${expected}, got ${actual}`);
                    }
                }
            }
            assertEqual(VRAM_SIZE, 1024, 'VRAM_SIZE');
        }],
    ];

    const results = [];
    let passed = 0;
    let failed = 0;

    for (const [name, fn] of tests) {
        try {
            fn();
            passed += 1;
            results.push({ name, ok: true });
        } catch (err) {
            failed += 1;
            results.push({ name, ok: false, detail: err.message });
        }
    }

    return {
        passed,
        failed,
        total: tests.length,
        results,
    };
}

import { OPCODES, REGISTERS } from './isa.js';

const LABEL_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BRACKET_REG_RE = /^\[([A-Za-z]+)\]$/;

function stripComment(line) {
    const idx = line.indexOf(';');
    return (idx === -1 ? line : line.slice(0, idx)).trim();
}

function parseRegister(token) {
    if (!token) return null;
    const upper = token.toUpperCase();
    return Object.prototype.hasOwnProperty.call(REGISTERS, upper)
        ? REGISTERS[upper]
        : null;
}

function parseBracketRegister(token) {
    if (!token) return null;
    const match = token.match(BRACKET_REG_RE);
    if (!match) return null;
    return parseRegister(match[1]);
}

function parseNumberLiteral(token) {
    if (!token) return null;
    let value;
    if (/^0[xX][0-9a-fA-F]+$/.test(token)) {
        value = parseInt(token.slice(2), 16);
    } else if (/^0[bB][01]+$/.test(token)) {
        value = parseInt(token.slice(2), 2);
    } else if (/^\d+$/.test(token)) {
        value = parseInt(token, 10);
    } else {
        return null;
    }
    return value;
}

function resolveValue(token, labels, lineNum) {
    const num = parseNumberLiteral(token);
    if (num !== null) {
        if (num < 0 || num > 0xffff) {
            throw new Error(`Line ${lineNum}: Immediate value '${token}' is out of 16-bit range (0..65535).`);
        }
        return num;
    }

    const key = token.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(labels, key)) {
        return labels[key];
    }

    if (LABEL_RE.test(token)) {
        throw new Error(`Line ${lineNum}: Undefined label '${token}'.`);
    }

    throw new Error(`Line ${lineNum}: Invalid value '${token}'.`);
}

function instructionSize(mnemonic, args, lineNum) {
    switch (mnemonic) {
        case 'NOP':
        case 'HALT':
        case 'RET':
            if (args.length !== 0) {
                throw new Error(`Line ${lineNum}: ${mnemonic} takes no operands.`);
            }
            return 1;

        case 'PUSH':
        case 'POP':
        case 'RAND':
            if (args.length !== 1) {
                throw new Error(`Line ${lineNum}: ${mnemonic} expects 1 register operand.`);
            }
            if (parseRegister(args[0]) === null) {
                throw new Error(`Line ${lineNum}: Invalid register '${args[0]}' (expected A, B, C, or D).`);
            }
            return 2;

        case 'JMP':
        case 'JZ':
        case 'JNZ':
        case 'JC':
        case 'CALL':
            if (args.length !== 1) {
                throw new Error(`Line ${lineNum}: ${mnemonic} expects 1 target address or label.`);
            }
            return 3;

        case 'LOAD':
        case 'AND':
        case 'SHL':
        case 'SHR':
            if (args.length !== 2) {
                throw new Error(`Line ${lineNum}: ${mnemonic} expects 2 operands (REG, value).`);
            }
            if (parseRegister(args[0]) === null) {
                throw new Error(`Line ${lineNum}: Invalid destination register '${args[0]}'.`);
            }
            if (mnemonic === 'LOAD' && parseRegister(args[1]) !== null) {
                throw new Error(`Line ${lineNum}: LOAD expects a number or label as the second operand (use MOV for registers).`);
            }
            return 4;

        case 'MOV':
            if (args.length !== 2) {
                throw new Error(`Line ${lineNum}: MOV expects 2 register operands (DST, SRC).`);
            }
            if (parseRegister(args[0]) === null || parseRegister(args[1]) === null) {
                throw new Error(`Line ${lineNum}: MOV expects registers A, B, C, or D.`);
            }
            return 3;

        case 'LOADM':
            if (args.length !== 2) {
                throw new Error(`Line ${lineNum}: LOADM expects 2 operands (REG, [ADDR_REG]).`);
            }
            if (parseRegister(args[0]) === null) {
                throw new Error(`Line ${lineNum}: Invalid destination register '${args[0]}'.`);
            }
            if (parseBracketRegister(args[1]) === null) {
                throw new Error(`Line ${lineNum}: LOADM expects a bracketed register like [B].`);
            }
            return 3;

        case 'STOREM':
            if (args.length !== 2) {
                throw new Error(`Line ${lineNum}: STOREM expects 2 operands ([ADDR_REG], SRC_REG).`);
            }
            if (parseBracketRegister(args[0]) === null) {
                throw new Error(`Line ${lineNum}: STOREM expects a bracketed register like [A].`);
            }
            if (parseRegister(args[1]) === null) {
                throw new Error(`Line ${lineNum}: Invalid source register '${args[1]}'.`);
            }
            return 3;

        case 'ADD':
        case 'SUB':
        case 'CMP':
            if (args.length !== 2) {
                throw new Error(`Line ${lineNum}: ${mnemonic} expects 2 operands.`);
            }
            if (parseRegister(args[0]) === null) {
                throw new Error(`Line ${lineNum}: Invalid destination register '${args[0]}'.`);
            }
            return parseRegister(args[1]) !== null ? 3 : 4;

        default:
            throw new Error(`Line ${lineNum}: Unknown instruction '${mnemonic}'.`);
    }
}

export function assemble(source) {
    if (typeof source !== 'string') {
        throw new Error('Assembly source must be a string.');
    }

    const lines = source.split(/\r?\n/);
    const labels = Object.create(null);
    const instructions = [];
    const errors = [];
    let addr = 0;

    // Pass 1: Collect labels and compute instruction addresses
    for (let i = 0; i < lines.length; i++) {
        const lineNum = i + 1;
        let text = stripComment(lines[i]);
        if (!text) continue;

        // Support one or more labels on a line (e.g. "loop: ADD A, 1")
        let labelError = false;
        while (text.includes(':')) {
            const colonIdx = text.indexOf(':');
            const labelName = text.slice(0, colonIdx).trim();
            text = text.slice(colonIdx + 1).trim();

            if (!LABEL_RE.test(labelName)) {
                errors.push(`Line ${lineNum}: Invalid label name '${labelName}'.`);
                labelError = true;
                break;
            }
            const key = labelName.toLowerCase();
            if (Object.prototype.hasOwnProperty.call(labels, key)) {
                errors.push(`Line ${lineNum}: Duplicate label '${labelName}'.`);
                labelError = true;
                break;
            }
            labels[key] = addr;
        }
        if (labelError || !text) continue;

        const firstSpace = text.search(/\s/);
        const mnemonic = (firstSpace === -1 ? text : text.slice(0, firstSpace)).toUpperCase();
        const rest = firstSpace === -1 ? '' : text.slice(firstSpace + 1).trim();
        const args = rest ? rest.split(',').map((part) => part.trim()) : [];

        if (args.some((arg) => arg === '')) {
            errors.push(`Line ${lineNum}: Empty operand (check trailing or double comma).`);
            continue;
        }

        try {
            const size = instructionSize(mnemonic, args, lineNum);
            instructions.push({ lineNum, addr, mnemonic, args, raw: text });
            addr += size;
        } catch (err) {
            errors.push(err.message);
        }
    }

    if (errors.length > 0) {
        const error = new Error(errors[0]);
        error.errors = errors;
        throw error;
    }

    if (addr > 0x0b00) {
        const msg = `Program size (${addr} bytes) exceeds program RAM (2816 bytes).`;
        const error = new Error(msg);
        error.errors = [msg];
        throw error;
    }

    // Pass 2: Emit raw bytes with resolved labels
    const out = [];
    const sourceMap = Object.create(null);

    const emit16 = (val) => {
        out.push((val >> 8) & 0xff, val & 0xff);
    };

    for (const instr of instructions) {
        const { lineNum, addr: pc, mnemonic, args, raw } = instr;
        sourceMap[pc] = { lineNum, text: raw };

        try {
            switch (mnemonic) {
                case 'NOP':
                    out.push(OPCODES.NOP);
                    break;
                case 'HALT':
                    out.push(OPCODES.HALT);
                    break;
                case 'RET':
                    out.push(OPCODES.RET);
                    break;

                case 'PUSH':
                    out.push(OPCODES.PUSH, parseRegister(args[0]));
                    break;
                case 'POP':
                    out.push(OPCODES.POP, parseRegister(args[0]));
                    break;
                case 'RAND':
                    out.push(OPCODES.RAND, parseRegister(args[0]));
                    break;

                case 'JMP':
                    out.push(OPCODES.JMP);
                    emit16(resolveValue(args[0], labels, lineNum));
                    break;
                case 'JZ':
                    out.push(OPCODES.JZ);
                    emit16(resolveValue(args[0], labels, lineNum));
                    break;
                case 'JNZ':
                    out.push(OPCODES.JNZ);
                    emit16(resolveValue(args[0], labels, lineNum));
                    break;
                case 'JC':
                    out.push(OPCODES.JC);
                    emit16(resolveValue(args[0], labels, lineNum));
                    break;
                case 'CALL':
                    out.push(OPCODES.CALL);
                    emit16(resolveValue(args[0], labels, lineNum));
                    break;

                case 'LOAD':
                    out.push(OPCODES.LOAD_IMM, parseRegister(args[0]));
                    emit16(resolveValue(args[1], labels, lineNum));
                    break;
                case 'MOV':
                    out.push(OPCODES.MOV, parseRegister(args[0]), parseRegister(args[1]));
                    break;
                case 'LOADM':
                    out.push(OPCODES.LOADM, parseRegister(args[0]), parseBracketRegister(args[1]));
                    break;
                case 'STOREM':
                    out.push(OPCODES.STOREM, parseBracketRegister(args[0]), parseRegister(args[1]));
                    break;

                case 'ADD': {
                    const rDst = parseRegister(args[0]);
                    const rSrc = parseRegister(args[1]);
                    if (rSrc !== null) {
                        out.push(OPCODES.ADD_REG, rDst, rSrc);
                    } else {
                        out.push(OPCODES.ADD_IMM, rDst);
                        emit16(resolveValue(args[1], labels, lineNum));
                    }
                    break;
                }
                case 'SUB': {
                    const rDst = parseRegister(args[0]);
                    const rSrc = parseRegister(args[1]);
                    if (rSrc !== null) {
                        out.push(OPCODES.SUB_REG, rDst, rSrc);
                    } else {
                        out.push(OPCODES.SUB_IMM, rDst);
                        emit16(resolveValue(args[1], labels, lineNum));
                    }
                    break;
                }
                case 'CMP': {
                    const rDst = parseRegister(args[0]);
                    const rSrc = parseRegister(args[1]);
                    if (rSrc !== null) {
                        out.push(OPCODES.CMP_REG, rDst, rSrc);
                    } else {
                        out.push(OPCODES.CMP_IMM, rDst);
                        emit16(resolveValue(args[1], labels, lineNum));
                    }
                    break;
                }

                case 'AND':
                    out.push(OPCODES.AND_IMM, parseRegister(args[0]));
                    emit16(resolveValue(args[1], labels, lineNum));
                    break;
                case 'SHL':
                    out.push(OPCODES.SHL_IMM, parseRegister(args[0]));
                    emit16(resolveValue(args[1], labels, lineNum));
                    break;
                case 'SHR':
                    out.push(OPCODES.SHR_IMM, parseRegister(args[0]));
                    emit16(resolveValue(args[1], labels, lineNum));
                    break;

                default:
                    throw new Error(`Line ${lineNum}: Internal assembler error for '${mnemonic}'.`);
            }
        } catch (err) {
            errors.push(err.message);
        }
    }

    if (errors.length > 0) {
        const error = new Error(errors[0]);
        error.errors = errors;
        throw error;
    }

    return {
        bytes: new Uint8Array(out),
        labels,
        sourceMap,
    };
}

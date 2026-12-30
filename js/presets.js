export const PRESETS = {
    matrix: `; Matrix Rain (Live Loop)
; RAM 0x0800..0x081F stores each column's current head Y (0..31)
; Writes directly to VRAM (0x0C00..0x0FFF)

    LOAD C, 0          ; column index x = 0
init_cols:
    RAND A
    AND A, 31          ; random starting row 0..31
    LOAD B, 0x0800
    ADD B, C
    STOREM [B], A
    ADD C, 1
    CMP C, 32
    JNZ init_cols

rain_loop:
    ; Pick a random column (0..31)
    RAND C
    AND C, 31

    ; Load current head Y for column C
    LOAD A, 0x0800
    ADD A, C
    LOADM B, [A]       ; B = old head Y

    ; Erase tail 7 rows behind old head
    MOV D, B
    SUB D, 7
    AND D, 31
    SHL D, 5           ; y * 32
    ADD D, C           ; + x
    LOAD A, 0x0C00
    ADD A, D
    LOAD D, 0          ; color 0 = background
    STOREM [A], D

    ; Dim trail pixel 3 rows behind old head (color 8 = dark green)
    MOV D, B
    SUB D, 3
    AND D, 31
    SHL D, 5
    ADD D, C
    LOAD A, 0x0C00
    ADD A, D
    LOAD D, 8
    STOREM [A], D

    ; Turn old head into bright green body (color 7)
    MOV D, B
    SHL D, 5
    ADD D, C
    LOAD A, 0x0C00
    ADD A, D
    LOAD D, 7
    STOREM [A], D

    ; Advance head Y = (Y + 1) & 31 and store back
    ADD B, 1
    AND B, 31
    LOAD A, 0x0800
    ADD A, C
    STOREM [A], B

    ; Draw bright mint head (color 15)
    MOV D, B
    SHL D, 5
    ADD D, C
    LOAD A, 0x0C00
    ADD A, D
    LOAD D, 15
    STOREM [A], D

    JMP rain_loop
`,

    gradient: `; 16-Color Diagonal Gradient
; Loops over every pixel (x, y) in 32x32 VRAM (0x0C00..0x0FFF)
; Color = ((x + y) >> 1) & 15

    LOAD B, 0          ; y = 0
row_loop:
    LOAD A, 0          ; x = 0
col_loop:
    ; Compute VRAM address = 0x0C00 + (y << 5) + x
    MOV C, B
    SHL C, 5
    ADD C, A
    ADD C, 0x0C00

    ; Compute diagonal palette color index (0..15)
    MOV D, A
    ADD D, B
    SHR D, 1
    AND D, 15

    STOREM [C], D      ; write pixel to VRAM

    ADD A, 1
    CMP A, 32
    JNZ col_loop

    ADD B, 1
    CMP B, 32
    JNZ row_loop

    HALT
`,

    painter: `; Pixel Painter (WASD / Arrows to move, Space to cycle color)
; Variables: 0x0900 = x, 0x0901 = y, 0x0902 = color

    LOAD A, 0x0900
    LOAD B, 16
    STOREM [A], B      ; x = 16
    ADD A, 1
    STOREM [A], B      ; y = 16
    ADD A, 1
    LOAD B, 7          ; bright green
    STOREM [A], B

    CALL draw_pixel

poll_key:
    LOAD A, 0x0BFF
    LOADM B, [A]       ; read keyboard register
    CMP B, 0
    JZ poll_key

    ; Consume keypress immediately
    LOAD C, 0
    STOREM [A], C

    CMP B, 1
    JZ move_up
    CMP B, 2
    JZ move_right
    CMP B, 3
    JZ move_down
    CMP B, 4
    JZ move_left
    CMP B, 5
    JZ next_color
    JMP poll_key

move_up:
    LOAD A, 0x0901
    LOADM B, [A]
    SUB B, 1
    AND B, 31
    STOREM [A], B
    CALL draw_pixel
    JMP poll_key

move_right:
    LOAD A, 0x0900
    LOADM B, [A]
    ADD B, 1
    AND B, 31
    STOREM [A], B
    CALL draw_pixel
    JMP poll_key

move_down:
    LOAD A, 0x0901
    LOADM B, [A]
    ADD B, 1
    AND B, 31
    STOREM [A], B
    CALL draw_pixel
    JMP poll_key

move_left:
    LOAD A, 0x0900
    LOADM B, [A]
    SUB B, 1
    AND B, 31
    STOREM [A], B
    CALL draw_pixel
    JMP poll_key

next_color:
    LOAD A, 0x0902
    LOADM B, [A]
    ADD B, 1
    AND B, 15          ; 0..15 (0 erases back to background)
    STOREM [A], B
    CALL draw_pixel
    JMP poll_key

draw_pixel:
    LOAD A, 0x0901
    LOADM C, [A]       ; C = y
    SHL C, 5           ; C = y * 32
    LOAD A, 0x0900
    LOADM D, [A]       ; D = x
    ADD C, D
    ADD C, 0x0C00      ; C = VRAM address

    LOAD A, 0x0902
    LOADM D, [A]       ; D = color
    STOREM [C], D
    RET
`,

    snake: `; Playable Snake (WASD / Arrows to steer)
; Memory layout:
;   0x0800..0x08FF : body X ring buffer
;   0x0900..0x09FF : body Y ring buffer
;   0x0A00         : head index (0..255)
;   0x0A01         : tail index (0..255)
;   0x0A02         : direction (1=U, 2=R, 3=D, 4=L)
;   0x0A03         : length / score
;   0x0BFF         : keyboard register

    ; Initialize 3-segment snake moving right
    LOAD A, 0x0800
    LOAD B, 14
    STOREM [A], B
    ADD A, 1
    LOAD B, 15
    STOREM [A], B
    ADD A, 1
    LOAD B, 16
    STOREM [A], B

    LOAD A, 0x0900
    LOAD B, 16
    STOREM [A], B
    ADD A, 1
    STOREM [A], B
    ADD A, 1
    STOREM [A], B

    ; Draw initial snake body (color 7) and head (color 15)
    LOAD A, 0x0E0E     ; (14, 16)
    LOAD B, 7
    STOREM [A], B
    ADD A, 1           ; (15, 16)
    STOREM [A], B
    ADD A, 1           ; (16, 16)
    LOAD B, 15
    STOREM [A], B

    ; Set head=2, tail=0, dir=2 (right), score=3
    LOAD A, 0x0A00
    LOAD B, 2
    STOREM [A], B
    ADD A, 1
    LOAD B, 0
    STOREM [A], B
    ADD A, 1
    LOAD B, 2
    STOREM [A], B
    ADD A, 1
    LOAD B, 3
    STOREM [A], B

    CALL spawn_food

game_loop:
    ; Delay while polling keyboard for responsive steering (~7-8 moves/sec at 60 kHz)
    LOAD C, 600
delay_loop:
    CALL read_input
    SUB C, 1
    JNZ delay_loop

    ; Load current head coords into B=x, C=y
    LOAD A, 0x0A00
    LOADM D, [A]       ; D = headIdx
    LOAD A, 0x0800
    ADD A, D
    LOADM B, [A]       ; B = headX
    LOAD A, 0x0900
    ADD A, D
    LOADM C, [A]       ; C = headY

    ; Paint old head as body green (color 7)
    MOV A, C
    SHL A, 5
    ADD A, B
    ADD A, 0x0C00
    PUSH D
    LOAD D, 7
    STOREM [A], D
    POP D

    ; Move head coords by current direction
    LOAD A, 0x0A02
    LOADM A, [A]       ; A = dir
    CMP A, 1
    JZ step_up
    CMP A, 2
    JZ step_right
    CMP A, 3
    JZ step_down
    ; dir == 4 (left)
    SUB B, 1
    AND B, 31
    JMP after_move

step_up:
    SUB C, 1
    AND C, 31
    JMP after_move

step_right:
    ADD B, 1
    AND B, 31
    JMP after_move

step_down:
    ADD C, 1
    AND C, 31

after_move:
    ; Save new head index = (headIdx + 1) & 0xFF
    ADD D, 1
    AND D, 255
    LOAD A, 0x0A00
    STOREM [A], D

    ; Store new head coords in ring buffers
    LOAD A, 0x0800
    ADD A, D
    STOREM [A], B
    LOAD A, 0x0900
    ADD A, D
    STOREM [A], C

    ; Compute target VRAM address in A
    MOV A, C
    SHL A, 5
    ADD A, B
    ADD A, 0x0C00

    ; Inspect what is already at target pixel
    LOADM D, [A]
    CMP D, 7           ; hit body?
    JZ game_over
    CMP D, 3           ; ate food?
    JZ ate_food

    ; Normal move: draw new head (color 15) and erase tail
    LOAD D, 15
    STOREM [A], D

    LOAD A, 0x0A01
    LOADM D, [A]       ; D = tailIdx
    LOAD A, 0x0800
    ADD A, D
    LOADM B, [A]       ; B = tailX
    LOAD A, 0x0900
    ADD A, D
    LOADM C, [A]       ; C = tailY

    ; Erase tail pixel in VRAM
    MOV A, C
    SHL A, 5
    ADD A, B
    ADD A, 0x0C00
    PUSH D
    LOAD D, 0
    STOREM [A], D
    POP D

    ; Advance tailIdx = (tailIdx + 1) & 0xFF
    ADD D, 1
    AND D, 255
    LOAD A, 0x0A01
    STOREM [A], D

    JMP game_loop

ate_food:
    ; Keep tail (grow by 1), draw head, increment score, spawn new food
    LOAD D, 15
    STOREM [A], D

    LOAD A, 0x0A03
    LOADM B, [A]
    ADD B, 1
    STOREM [A], B

    CALL spawn_food
    JMP game_loop

game_over:
    ; Flash collision pixel red and halt
    LOAD D, 3
    STOREM [A], D
    HALT

read_input:
    PUSH A
    PUSH B
    PUSH D

    LOAD A, 0x0BFF
    LOADM B, [A]
    CMP B, 0
    JZ input_done

    ; Clear key register after reading
    LOAD D, 0
    STOREM [A], D

    ; Ignore non-directional keys
    CMP B, 5
    JC dir_check
    JMP input_done

dir_check:
    LOAD A, 0x0A02
    LOADM D, [A]       ; D = current dir

    ; Prevent 180-degree reversal (1<->3, 2<->4)
    CMP B, 1
    JZ try_up
    CMP B, 2
    JZ try_right
    CMP B, 3
    JZ try_down
    ; B == 4 (left)
    CMP D, 2
    JZ input_done
    JMP set_dir

try_up:
    CMP D, 3
    JZ input_done
    JMP set_dir

try_right:
    CMP D, 4
    JZ input_done
    JMP set_dir

try_down:
    CMP D, 1
    JZ input_done

set_dir:
    STOREM [A], B

input_done:
    POP D
    POP B
    POP A
    RET

spawn_food:
    RAND B
    AND B, 31
    RAND C
    AND C, 31
    MOV A, C
    SHL A, 5
    ADD A, B
    ADD A, 0x0C00
    LOADM D, [A]
    CMP D, 0
    JNZ spawn_food     ; retry if occupied
    LOAD D, 3          ; red food
    STOREM [A], D
    RET
`,
};

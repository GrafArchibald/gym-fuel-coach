import os
import struct
import zlib

# Pure-Python 1024x1024 PNG generator (no external dependencies required)
W, H = 1024, 1024
out_path = os.path.join(os.path.dirname(__file__), '..', 'assets', 'icon-1024.png')
os.makedirs(os.path.dirname(out_path), exist_ok=True)

def png_chunk(chunk_type, data):
    chunk = chunk_type + data
    return struct.pack('>I', len(data)) + chunk + struct.pack('>I', zlib.crc32(chunk) & 0xFFFFFFFF)

rows = []
cx, cy = W / 2.0, H / 2.0
for y in range(H):
    row = bytearray([0])  # filter byte
    dy = y - cy
    t = y / float(H - 1)
    for x in range(W):
        dx = x - cx
        # Deep dark navy -> indigo radial/vertical gradient
        r = int(11 + 14 * t)
        g = int(17 + 20 * (1.0 - t))
        b = int(32 + 48 * t)

        dist = (dx * dx + dy * dy) ** 0.5
        # Subtle glowing cyan ring
        if 315 <= dist <= 365:
            r, g, b = 56, 189, 248
        elif 275 <= dist < 315:
            r, g, b = 30, 58, 138
        # Stylized dumbbell bar & plates in center
        in_bar = abs(dy) <= 28 and abs(dx) <= 195
        in_left_plate = -220 <= dx <= -135 and abs(dy) <= 125
        in_right_plate = 135 <= dx <= 220 and abs(dy) <= 125
        in_left_outer = -260 <= dx <= -228 and abs(dy) <= 85
        in_right_outer = 228 <= dx <= 260 and abs(dy) <= 85
        if in_bar or in_left_plate or in_right_plate or in_left_outer or in_right_outer:
            r, g, b = 248, 250, 252

        row.append(r)
        row.append(g)
        row.append(b)
    rows.append(bytes(row))

raw_data = b''.join(rows)
ihdr = struct.pack('>IIBBBBB', W, H, 8, 2, 0, 0, 0)
png = b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', ihdr) + png_chunk(b'IDAT', zlib.compress(raw_data, 6)) + png_chunk(b'IEND', b'')

with open(out_path, 'wb') as f:
    f.write(png)
print('Generated icon:', os.path.abspath(out_path), len(png), 'bytes')

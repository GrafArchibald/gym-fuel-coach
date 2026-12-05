import os
import struct
import zlib

# Pure-Python 1024x1024 Casio Night-Red Military Digital Icon (#000000 + #c41e1e)
W, H = 1024, 1024
out_path = os.path.join(os.path.dirname(__file__), '..', 'assets', 'icon-1024.png')
os.makedirs(os.path.dirname(out_path), exist_ok=True)

def png_chunk(chunk_type, data):
    chunk = chunk_type + data
    return struct.pack('>I', len(data)) + chunk + struct.pack('>I', zlib.crc32(chunk) & 0xFFFFFFFF)

RED = (196, 30, 30)
DIM = (92, 16, 16)
BLK = (0, 0, 0)

rows = []
for y in range(H):
    row = bytearray([0])
    for x in range(W):
        r, g, b = BLK
        # Outer sharp bezel frame
        in_outer = (110 <= x <= 914 and (110 <= y <= 136 or 888 <= y <= 914)) or (
            110 <= y <= 914 and (110 <= x <= 136 or 888 <= x <= 914)
        )
        # Inner dim hairline frame
        in_inner = (165 <= x <= 859 and (165 <= y <= 176 or 848 <= y <= 859)) or (
            165 <= y <= 859 and (165 <= x <= 176 or 848 <= x <= 859)
        )
        # Sharp segmented dumbbell / digital bar emblem
        bar = 492 <= y <= 532 and 310 <= x <= 714
        lp1 = 270 <= x <= 340 and 385 <= y <= 639
        lp2 = 215 <= x <= 255 and 430 <= y <= 594
        rp1 = 684 <= x <= 754 and 385 <= y <= 639
        rp2 = 769 <= x <= 809 and 430 <= y <= 594
        # Top status LCD segments
        seg_row = 225 <= y <= 265 and any(
            (215 + i * 76) <= x <= (215 + i * 76 + 52) for i in range(8)
        )
        # Bottom tactical divider ticks
        bot_row = 755 <= y <= 785 and any(
            (215 + i * 152) <= x <= (215 + i * 152 + 110) for i in range(4)
        )

        if in_outer or bar or lp1 or lp2 or rp1 or rp2:
            r, g, b = RED
        elif in_inner or seg_row or bot_row:
            r, g, b = DIM

        row.append(r)
        row.append(g)
        row.append(b)
    rows.append(bytes(row))

raw_data = b''.join(rows)
ihdr = struct.pack('>IIBBBBB', W, H, 8, 2, 0, 0, 0)
png = b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', ihdr) + png_chunk(b'IDAT', zlib.compress(raw_data, 6)) + png_chunk(b'IEND', b'')

with open(out_path, 'wb') as f:
    f.write(png)
print('Generated Casio Night-Red icon:', os.path.abspath(out_path), len(png), 'bytes')

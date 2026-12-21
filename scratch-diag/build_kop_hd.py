"""Bangun sppd-kop HD: logo resolusi tinggi + teks info dirender ulang.

Geometri diukur dari kop lama (954x281, S=1) lalu diskala 4x ke 3816x1124.
"""
from PIL import Image, ImageDraw, ImageFont
import numpy as np

S = 4
W, H = 954 * S, 281 * S  # 3816 x 1124

BLUE = (4, 111, 164)      # warna dominan teks kop lama & logo
ORANGE = (239, 133, 26)   # "YAYASAN" di logo
FONT = r"C:\Windows\Fonts\arialbd.ttf"

logo = Image.open(r"C:\Users\MyBook Hype AMD\Downloads\aset foto webp\logo-yayasan2.webp").convert("RGBA")
la = np.array(logo)

# bounding box konten (non-putih, alpha cukup) di area logo
nonwhite = (la[:, :, 3] > 128) & (np.any(la[:, :, :3] < 245, axis=2))
ys, xs = np.where(nonwhite)
pad = 6
crop = logo.crop((max(xs.min() - pad, 0), max(ys.min() - pad, 0),
                  min(xs.max() + pad, logo.width), min(ys.max() + pad, logo.height)))
print("crop logo:", crop.size, "aspect", round(crop.width / crop.height, 3))

# box logo S=1: x 65-330, y 10-279  -> skala S
box = (65 * S, 10 * S, 330 * S, 279 * S)
scale = min((box[2] - box[0]) / crop.width, (box[3] - box[1]) / crop.height)
nw, nh = int(crop.width * scale), int(crop.height * scale)
logo_r = crop.resize((nw, nh), Image.LANCZOS)
cx = (box[0] + box[2]) // 2
cy = (box[1] + box[3]) // 2
print("logo resized:", (nw, nh))

canvas = Image.new("RGB", (W, H), "white")
canvas.paste(logo_r, (cx - nw // 2, cy - nh // 2), logo_r if logo_r.mode == "RGBA" else None)

d = ImageDraw.Draw(canvas)

# bar vertikal: S=1 x 293-297, y 75-210
d.rectangle([293 * S, 75 * S, 297 * S, 210 * S], fill=BLUE)

# 4 baris info: S=1 mulai x 330, y tengah baris 62.5/102.5/142.5/182.5
font = ImageFont.truetype(FONT, 22 * S)
lines = [
    "Akta Notaris Yunita Permatasari, SH No. 11 Tahun 2019",
    "NPWP : 91.763.955.3-063.000",
    "Nazhir Wakaf BWI No. 3.3.00397",
    "almaghfirah.or.id",
]
for i, t in enumerate(lines):
    ymid = (62.5 + i * 40) * S
    bbox = d.textbbox((0, 0), t, font=font)
    th = bbox[3] - bbox[1]
    d.text((330 * S, ymid - th / 2 - bbox[1]), t, font=font, fill=BLUE)
    print(f"line {i}: width={bbox[2]} end_x={330*S + bbox[2]}")

out = r"c:\absensi-vercel\public\sppd-kop.png"
canvas.save(out, "PNG", optimize=True)
print("saved", out, canvas.size)

# pratinjau 50% agar mudah dilihat
canvas.resize((W // 2, H // 2), Image.LANCZOS).save(r"c:\absensi-vercel\scratch-diag\kop-hd-preview.png")

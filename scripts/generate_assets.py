import zlib
import struct
import math
import os
import sys

def create_png(width, height, get_pixel_rgba):
    """
    Creates a PNG in pure python using zlib and struct.
    get_pixel_rgba(x, y) returns (r, g, b, a) with 0-255 values.
    """
    raw_data = bytearray()
    for y in range(height):
        raw_data.append(0)  # filter type 0 (None)
        for x in range(width):
            r, g, b, a = get_pixel_rgba(x, y)
            raw_data.extend((r, g, b, a))

    compressed = zlib.compress(bytes(raw_data), 9)

    def chunk(chunk_type, data):
        c = chunk_type + data
        crc = zlib.crc32(c) & 0xffffffff
        return struct.pack('>I', len(data)) + c + struct.pack('>I', crc)

    ihdr = struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)
    png_bytes = (
        b'\x89PNG\r\n\x1a\n' +
        chunk(b'IHDR', ihdr) +
        chunk(b'IDAT', compressed) +
        chunk(b'IEND', b'')
    )
    return png_bytes

def generate_assets(targets=None):
    os.makedirs('assets', exist_ok=True)
    selected = (
        set(targets)
        if targets
        else {'icon', 'adaptive-icon', 'splash', 'favicon', 'notification-icon'}
    )

    if 'icon' in selected:
        # 1. App Icon (1024x1024, Solid #0B0F17 background, Apple & Play Store compliant)
        print("Generating assets/icon.png (1024x1024)...")
        def icon_pixel(x, y):
            cx, cy = 512, 512
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)

            # Base background #0B0F17
            bg_r, bg_g, bg_b = 11, 15, 23

            # Glowing outer ring: R_inner = 280, R_outer = 350
            ring_outer = 340
            ring_inner = 280
            ring_mid = (ring_outer + ring_inner) / 2
            ring_half_thick = (ring_outer - ring_inner) / 2

            # Two vertical calm bars inside (pause emblem)
            # Bar 1: x in [-110, -50], y in [-140, 140]
            # Bar 2: x in [50, 110], y in [-140, 140]
            in_bar1 = (-110 <= dx <= -45) and (-140 <= dy <= 140)
            in_bar2 = (45 <= dx <= 110) and (-140 <= dy <= 140)

            # Gradient color across y: top #38BDF8 (56, 189, 248) to bottom #10B981 (16, 185, 129)
            t = (dy + 350) / 700.0
            t = max(0.0, min(1.0, t))
            fg_r = int(56 * (1 - t) + 16 * t)
            fg_g = int(189 * (1 - t) + 185 * t)
            fg_b = int(248 * (1 - t) + 129 * t)

            if ring_inner - 2 <= dist <= ring_outer + 2:
                # Distance from ring center line
                d_from_mid = abs(dist - ring_mid)
                if d_from_mid <= ring_half_thick:
                    # Anti-aliasing edge
                    edge_dist = ring_half_thick - d_from_mid
                    alpha = min(1.0, max(0.0, edge_dist))
                    r = int(bg_r * (1 - alpha) + fg_r * alpha)
                    g = int(bg_g * (1 - alpha) + fg_g * alpha)
                    b = int(bg_b * (1 - alpha) + fg_b * alpha)
                    return (r, g, b, 255)

            # Draw rounded pause bars
            for bar_cx in (-77.5, 77.5):
                bar_dx = abs(dx - bar_cx)
                bar_dy = abs(dy)
                # Rounded rect dimensions
                rw, rh, rad = 32.5, 140, 20
                # Distance to rounded rect
                qx = max(0.0, bar_dx - (rw - rad))
                qy = max(0.0, bar_dy - (rh - rad))
                d_box = math.hypot(qx, qy) - rad
                if d_box <= 1.0:
                    alpha = min(1.0, max(0.0, -d_box + 1.0))
                    r = int(bg_r * (1 - alpha) + fg_r * alpha)
                    g = int(bg_g * (1 - alpha) + fg_g * alpha)
                    b = int(bg_b * (1 - alpha) + fg_b * alpha)
                    return (r, g, b, 255)

            return (bg_r, bg_g, bg_b, 255)

        with open('assets/icon.png', 'wb') as f:
            f.write(create_png(1024, 1024, icon_pixel))

    if 'adaptive-icon' in selected:
        # 2. Adaptive Icon (1024x1024, transparent background, safe-zone scaled)
        print("Generating assets/adaptive-icon.png (1024x1024)...")
        def adaptive_pixel(x, y):
            cx, cy = 512, 512
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)

            # Scale down slightly for Android mask (safe zone is inner 66% = radius ~330)
            scale = 0.85
            sdx = dx / scale
            sdy = dy / scale
            sdist = dist / scale

            ring_outer = 340
            ring_inner = 280
            ring_mid = (ring_outer + ring_inner) / 2
            ring_half_thick = (ring_outer - ring_inner) / 2

            t = (sdy + 350) / 700.0
            t = max(0.0, min(1.0, t))
            fg_r = int(56 * (1 - t) + 16 * t)
            fg_g = int(189 * (1 - t) + 185 * t)
            fg_b = int(248 * (1 - t) + 129 * t)

            if ring_inner - 2 <= sdist <= ring_outer + 2:
                d_from_mid = abs(sdist - ring_mid)
                if d_from_mid <= ring_half_thick:
                    edge_dist = ring_half_thick - d_from_mid
                    alpha = int(255 * min(1.0, max(0.0, edge_dist)))
                    return (fg_r, fg_g, fg_b, alpha)

            for bar_cx in (-77.5, 77.5):
                bar_dx = abs(sdx - bar_cx)
                bar_dy = abs(sdy)
                rw, rh, rad = 32.5, 140, 20
                qx = max(0.0, bar_dx - (rw - rad))
                qy = max(0.0, bar_dy - (rh - rad))
                d_box = math.hypot(qx, qy) - rad
                if d_box <= 1.0:
                    alpha = int(255 * min(1.0, max(0.0, -d_box + 1.0)))
                    return (fg_r, fg_g, fg_b, alpha)

            return (0, 0, 0, 0)

        with open('assets/adaptive-icon.png', 'wb') as f:
            f.write(create_png(1024, 1024, adaptive_pixel))

    if 'splash' in selected:
        # 3. Splash Screen Icon (1024x1024, transparent background, Android 12+ safe-zone compliant)
        print("Generating assets/splash.png (1024x1024)...")
        def splash_pixel(x, y):
            cx, cy = 512, 512
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)

            # 640px outer diameter (62.5% of 1024px) fits inside Android 12+'s 66.7% circular safe zone
            ring_outer = 320
            ring_inner = 262
            ring_mid = (ring_outer + ring_inner) / 2
            ring_half_thick = (ring_outer - ring_inner) / 2

            t = (dy + 320) / 640.0
            t = max(0.0, min(1.0, t))
            fg_r = int(56 * (1 - t) + 16 * t)
            fg_g = int(189 * (1 - t) + 185 * t)
            fg_b = int(248 * (1 - t) + 129 * t)

            if ring_inner - 2 <= dist <= ring_outer + 2:
                d_from_mid = abs(dist - ring_mid)
                if d_from_mid <= ring_half_thick:
                    edge_dist = ring_half_thick - d_from_mid
                    alpha = int(255 * min(1.0, max(0.0, edge_dist)))
                    return (fg_r, fg_g, fg_b, alpha)

            for bar_cx in (-73.0, 73.0):
                bar_dx = abs(dx - bar_cx)
                bar_dy = abs(dy)
                rw, rh, rad = 30.5, 132.0, 19.0
                qx = max(0.0, bar_dx - (rw - rad))
                qy = max(0.0, bar_dy - (rh - rad))
                d_box = math.hypot(qx, qy) - rad
                if d_box <= 1.0:
                    alpha = int(255 * min(1.0, max(0.0, -d_box + 1.0)))
                    return (fg_r, fg_g, fg_b, alpha)

            return (0, 0, 0, 0)

        with open('assets/splash.png', 'wb') as f:
            f.write(create_png(1024, 1024, splash_pixel))

    if 'favicon' in selected:
        # 4. Favicon (48x48)
        print("Generating assets/favicon.png (48x48)...")
        def favicon_pixel(x, y):
            cx, cy = 24, 24
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)

            ring_outer = 22
            ring_inner = 16
            ring_mid = (ring_outer + ring_inner) / 2
            ring_half_thick = (ring_outer - ring_inner) / 2

            fg_r, fg_g, fg_b = 56, 189, 248

            if ring_inner - 1 <= dist <= ring_outer + 1:
                d_from_mid = abs(dist - ring_mid)
                if d_from_mid <= ring_half_thick:
                    return (fg_r, fg_g, fg_b, 255)

            for bar_cx in (-6, 6):
                if abs(dx - bar_cx) <= 2 and abs(dy) <= 8:
                    return (fg_r, fg_g, fg_b, 255)

            return (11, 15, 23, 255)

        with open('assets/favicon.png', 'wb') as f:
            f.write(create_png(48, 48, favicon_pixel))

    if 'notification-icon' in selected:
        # 5. Android Notification Icon (96x96, White silhouette on transparent background)
        print("Generating assets/notification-icon.png (96x96)...")
        def notif_pixel(x, y):
            cx, cy = 48, 48
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)

            ring_outer = 40
            ring_inner = 30
            ring_mid = (ring_outer + ring_inner) / 2
            ring_half_thick = (ring_outer - ring_inner) / 2

            if ring_inner - 1 <= dist <= ring_outer + 1:
                d_from_mid = abs(dist - ring_mid)
                if d_from_mid <= ring_half_thick:
                    edge_dist = ring_half_thick - d_from_mid
                    alpha = int(255 * min(1.0, max(0.0, edge_dist)))
                    return (255, 255, 255, alpha)

            for bar_cx in (-12.0, 12.0):
                bar_dx = abs(dx - bar_cx)
                bar_dy = abs(dy)
                rw, rh, rad = 5.0, 16.0, 3.0
                qx = max(0.0, bar_dx - (rw - rad))
                qy = max(0.0, bar_dy - (rh - rad))
                d_box = math.hypot(qx, qy) - rad
                if d_box <= 1.0:
                    alpha = int(255 * min(1.0, max(0.0, -d_box + 1.0)))
                    return (255, 255, 255, alpha)

            return (0, 0, 0, 0)

        with open('assets/notification-icon.png', 'wb') as f:
            f.write(create_png(96, 96, notif_pixel))

    print("All assets successfully generated!")

if __name__ == '__main__':
    generate_assets(sys.argv[1:] or None)

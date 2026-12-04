import unittest

from inventory.fixtures import sheet
from inventory.geometry import decode, rectify
from inventory.grid import cell_boxes, deskew, detect


class GeometryTests(unittest.TestCase):
    def test_held_out_layouts_use_detected_boundaries(self):
        for layout in (1, 2):
            with self.subTest(layout=layout):
                image, truth = sheet(layout=layout, style=2, stress="skew")
                aligned = deskew(image)
                x, y = detect(aligned)
                rows, _ = cell_boxes(x, y)
                self.assertEqual(len(rows), len(truth["rows"]))
                self.assertTrue(all(left[2] < right[0] for left, right in rows))
                self.assertGreater(abs(x[1] - 270), 20)

    def test_perspective_corners_must_be_convex_and_in_bounds(self):
        image, _ = sheet()
        with self.assertRaises(ValueError):
            rectify(image, [(10,10), (500,500), (500,10), (10,500)])
        changed = rectify(image, [(0,0), (image.width-1,0),
                                  (image.width-1,image.height-1), (0,image.height-1)])
        self.assertEqual(changed.size, (image.width-1, image.height-1))

    def test_detects_one_hundred_inventory_rows(self):
        from PIL import Image, ImageDraw

        image = Image.new("L", (460, 2840), 255)
        draw = ImageDraw.Draw(image)
        for i in range(103):
            y = 36 + i * 27
            draw.line((20, y, 440, y), fill=10, width=3)
        for x in (20, 200, 440):
            draw.line((x, 36, x, 36 + 102 * 27), fill=10, width=3)
        rows, total = cell_boxes(*detect(image))
        self.assertEqual(len(rows), 100)
        self.assertGreater(total[1], rows[-1][1][1])

    def test_decodes_large_portrait_using_phone_orientation_metadata(self):
        from io import BytesIO
        from PIL import Image

        photo = Image.new("RGB", (900, 600), "white")
        photo.paste("black", (0, 0, 150, 80))
        exif = photo.getexif()
        exif[274] = 6
        output = BytesIO()
        photo.save(output, "JPEG", exif=exif)
        raw = output.getvalue().ljust(9_990_000, b"\x00")
        oriented = decode(raw)
        self.assertEqual(oriented.size, (600, 900))
        self.assertLess(oriented.getpixel((550, 60))[0], 30)
        self.assertEqual(rectify(oriented, [(0, 0), (599, 0), (599, 899), (0, 899)]).size, (599, 899))

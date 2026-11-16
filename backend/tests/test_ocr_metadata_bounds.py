"""A bounded synthetic EXIF alias fixture must not multiply retained metadata."""
import io
import struct
import warnings

from PIL import Image

from services import document_ocr


def test_rotating_small_jpeg_does_not_amplify_aliased_exif_metadata(monkeypatch):
    count = 768
    size = 8 + 2 + 12 * count + 4
    tags = b"".join(struct.pack("<HHLL", 1000 + index, 1, size - 1, 1) for index in range(count))
    exif = b"Exif\x00\x00II*\x00" + struct.pack("<LH", 8, count) + tags + b"\x00" * 4
    output = io.BytesIO()
    Image.new("RGB", (1, 1), "white").save(output, format="JPEG", exif=exif)
    content = output.getvalue()
    original_open = Image.open
    retained = []

    def observed_open(*args, **kwargs):
        image = original_open(*args, **kwargs)
        info = getattr(getattr(image, "_exif", None), "_info", None)
        retained.append(sum(len(value) for value in getattr(info, "_tagdata", {}).values()))
        return image

    monkeypatch.setattr(Image, "open", observed_open)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        rotated = document_ocr._rotated(content, "image/jpeg", 90)
    assert rotated is not None
    assert len(retained) == 1
    assert retained[0] < len(content) * 2
    with original_open(io.BytesIO(rotated)) as result:
        assert result.size == (1, 1)
